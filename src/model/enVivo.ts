// Convierte los datos en vivo (/api/datos) en supuestos del modelo.
import type { Parametros } from './simulacion'
import { FECHA_CORTE } from '../data/sistema'

export type PuntoSerie = { t: string; v: number }

export type DatosCelec = {
  url: string
  mazar: {
    cota: number
    hora: string
    ritmo24h: number | null
    ritmo72h: number | null
    diasACritica: number | null
    caudalAhora: number | null
    caudal24h: number | null
    caudal72h: number | null
    unidades: number | null
    serieCota: PuntoSerie[]
  }
  amaluzaCota: number | null
  cuencaPaute24h: number | null
  coca: { caudalAhora: number | null; caudal6h: number | null; caudal24h: number | null; unidades: number | null; mwAhora: number | null; mw24h: number | null; serieCaudal: PuntoSerie[] }
  paute: { mwAhora: number; mazarMW: number | null; molinoMW: number | null; sopladoraMW: number | null; mw24h: number }
}

export type LluviaCuenca = { id: string; nombre: string; dias: { fecha: string; mm: number; pronostico: boolean }[]; pasado7: number; proximos7: number }

// Coca Codo detenida con mucho caudal = crecida con sedimentos (CELEC cierra la captación)
export function estadoCoca(c: DatosCelec['coca']) {
  const q = c.caudalAhora ?? c.caudal6h ?? 0
  if (c.unidades === 0 && q >= 280) return { codigo: 'crecida' as const, texto: 'Detenida por crecida y sedimentos' }
  if (c.unidades === 0) return { codigo: 'detenida' as const, texto: 'Detenida' }
  if (q < 200) return { codigo: 'bajo' as const, texto: 'Caudal bajo' }
  return { codigo: 'normal' as const, texto: 'Operando' }
}

export type DatosVivo = {
  consultado: string
  celec?: DatosCelec | null
  lluvia?: LluviaCuenca[] | null
  cenace: null | {
    url: string
    fechaTiempoReal: string | null
    fechaDiaria: string | null
    demandaActualMW: number
    demandaMaxHoyMW: number
    demandaMaxAyerMW: number
    importacionActualMW: number
    importacionPromAyerMW: number
    termicaMaxAyerMW: number
    hidroPromAyerMW: number
    plantasPromAyerMW: Record<string, number>
  }
  mazar: null | { cota: number; fechaPublicacion: string; titulo: string; url: string; fuente: string }
  errores: string[]
}

export type Cambio = { campo: string; antes: string; ahora: string; nota: string }

export const horaEc = (iso: string) => new Date(iso).toLocaleTimeString('es-EC', { timeZone: 'America/Guayaquil', hour: '2-digit', minute: '2-digit' })
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const ok = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

export function aplicarDatos(base: Parametros, d: DatosVivo) {
  const p: Parametros = { ...base }
  const cambios: Cambio[] = []
  const c = d.cenace
  const ce = d.celec

  // CELEC (oficial, horario): cota, caudal de entrada a Mazar y estado de Coca Codo
  if (ce) {
    p.cotaInicial = ce.mazar.cota
    cambios.push({ campo: 'Cota de Mazar', antes: `${base.cotaInicial.toFixed(2)} msnm`, ahora: `${ce.mazar.cota.toFixed(2)} msnm`, nota: `CELEC, lectura de las ${horaEc(ce.mazar.hora)}` })
    const q = ce.mazar.caudal72h ?? ce.mazar.caudal24h
    if (ok(q) && q > 0) {
      p.caudalPauteBase = Math.round(clamp(q, 8, 200) * 10) / 10
      cambios.push({ campo: 'Caudal de entrada a Mazar', antes: `${base.caudalPauteBase} m³/s`, ahora: `${p.caudalPauteBase} m³/s`, nota: 'Promedio 72 h (CELEC)' })
    }
    const qc = ce.coca.caudal24h
    if (ok(qc) && qc > 0) {
      p.caudalCocaBase = Math.round(clamp(qc, 60, 300))
      cambios.push({ campo: 'Caudal del río Coca', antes: `≈${base.caudalCocaBase} m³/s`, ahora: `≈${p.caudalCocaBase} m³/s`, nota: 'Promedio 24 h (CELEC)' })
    }
    const est = estadoCoca(ce.coca)
    if (est.codigo === 'crecida' || est.codigo === 'detenida') {
      p.cocaFueraDias = 1
      cambios.push({ campo: 'Coca Codo Sinclair', antes: 'operando', ahora: est.texto.toLowerCase(), nota: `Se asume fuera ${p.cocaFueraDias} día(s)` })
    }
  }

  // Lluvia: pronóstico de 7 días frente a los 7 días anteriores en la cuenca del Paute
  const paute = d.lluvia?.find((x) => x.id === 'paute')
  if (paute) {
    p.hidrologia = Math.round(clamp(((paute.proximos7 + 5) / (paute.pasado7 + 5)) ** 0.4, 0.6, 1.6) * 100) / 100
    cambios.push({ campo: 'Hidrología (lluvia)', antes: `×${base.hidrologia.toFixed(2)}`, ahora: `×${p.hidrologia.toFixed(2)}`, nota: `Paute: ${paute.pasado7} mm últimos 7 d → ${paute.proximos7} mm pronosticados` })
  }

  if (!ce && d.mazar && d.mazar.fechaPublicacion.slice(0, 10) >= FECHA_CORTE) {
    p.cotaInicial = d.mazar.cota
    cambios.push({ campo: 'Cota de Mazar', antes: `${base.cotaInicial.toFixed(2)} msnm`, ahora: `${d.mazar.cota.toFixed(2)} msnm`, nota: `Publicada ${new Date(d.mazar.fechaPublicacion).toLocaleDateString('es-EC', { day: 'numeric', month: 'short' })}` })
  }
  if (c) {
    const ccs = c.plantasPromAyerMW['Coca Codo']
    if (!ce && ok(ccs) && ccs > 0) {
      p.caudalCocaBase = Math.round(clamp((ccs / 5.33) * 1.05, 60, 300))
      cambios.push({ campo: 'Coca Codo Sinclair', antes: `≈${base.caudalCocaBase} m³/s`, ahora: `≈${p.caudalCocaBase} m³/s`, nota: `${ccs} MW promedio ayer` })
    }
    const dem = Math.max(c.demandaMaxAyerMW || 0, c.demandaMaxHoyMW || 0)
    if (dem > 3000) {
      p.demandaPico = Math.round(clamp(dem, 4600, 5800) / 25) * 25
      cambios.push({ campo: 'Demanda pico', antes: `${base.demandaPico} MW`, ahora: `${p.demandaPico} MW`, nota: 'Máximo de ayer/hoy (CENACE)' })
    }
    if (ok(c.importacionPromAyerMW)) {
      const imp = c.importacionPromAyerMW
      p.probImportacion = Math.round((imp < 30 ? 0.25 : clamp(0.3 + imp / 400, 0.3, 0.9)) * 20) / 20
      cambios.push({ campo: 'Importación de Colombia', antes: `${Math.round(base.probImportacion * 100)}% de días`, ahora: `${Math.round(p.probImportacion * 100)}% de días`, nota: `${imp} MW promedio ayer` })
    }
    if (ok(c.termicaMaxAyerMW) && c.termicaMaxAyerMW > 300) {
      p.capacidadTermica = Math.round(clamp(c.termicaMaxAyerMW / base.disponibilidadTermica, 900, 2200) / 10) * 10
      cambios.push({ campo: 'Capacidad térmica', antes: `${base.capacidadTermica} MW`, ahora: `${p.capacidadTermica} MW`, nota: `Pico térmico ayer ${c.termicaMaxAyerMW} MW` })
    }
  }
  return { params: p, cambios }
}

export async function pedirDatos(): Promise<DatosVivo> {
  const r = await fetch('/api/datos', { headers: { accept: 'application/json' } })
  const j = (await r.json().catch(() => null)) as DatosVivo | null
  if (!j) throw new Error(`El servidor respondió ${r.status}`)
  if (!j.celec && !j.cenace && !j.mazar) throw new Error(j.errores.join(' · ') || 'Sin datos')
  return j
}
