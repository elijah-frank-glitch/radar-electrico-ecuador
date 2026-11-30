// Lectura de la API pública (Oracle ORDS) que alimenta las gráficas oficiales de CELEC:
//   https://generacioncsr.celec.gob.ec/graficasproduccion/  y  /graficasproduccionCELEC/
// Datos horarios de cotas, caudales, unidades en línea y energía por central.
//
// Detalle de la API (encontrado inspeccionando esas páginas):
//  - /ords/csr/sardomcsr/pointValues?mrid=&fechaInicio=&fechaFin=&fecha=dd/MM/yyyy HH:mm:ss
//    devuelve 24 filas horarias del DÍA LOCAL indicado en "fecha" (Ecuador, UTC-5); horas futuras = null.
//  - /ords/csr/sardom<central>/<central>EnerDia?fecha=... energía horaria (MWh ≈ MW) del día.

const HOST = 'https://generacioncsr.celec.gob.ec:8443/ords/csr'
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; RadarElectricoEC/1.0; +https://radar-electrico-ecuador.vercel.app)' }

// Identificadores (mrid) usados por las gráficas oficiales de CELEC
export const PUNTOS = {
  mazarCota: 30031,
  mazarCaudal: 30538, // caudal afluente al embalse (m³/s)
  mazarUnidades: 30503,
  amaluzaCota: 24019, // embalse de Paute-Molino
  molinoCaudal: 24811,
  molinoUnidades: 44822,
  pauteCuenca: 24812, // caudal de la cuenca del Paute
  cocaCaudal: 100037, // río Coca en la captación
  cocaUnidades: 100503,
} as const

export const ENERGIA = {
  mazar: 'sardommaz/mazEnerDia',
  molino: 'sardommol/molEnerDia',
  sopladora: 'sardomsop/sopEnerDia',
  coca: 'sardomccs/ccsEnerDia',
} as const

export type Punto = { t: string; v: number } // t = ISO UTC
const pad = (n: number) => String(n).padStart(2, '0')

// Día local de Ecuador (UTC-5, sin horario de verano) desplazado "atras" días
function diaEcuador(atras: number) {
  const ec = new Date(Date.now() - 5 * 3600e3)
  const d = new Date(Date.UTC(ec.getUTCFullYear(), ec.getUTCMonth(), ec.getUTCDate() - atras))
  const ini = new Date(d.getTime() + 5 * 3600e3)
  return {
    fechaInicio: ini.toISOString(),
    fechaFin: new Date(ini.getTime() + 24 * 3600e3).toISOString(),
    fecha: `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} 00:00:00`,
  }
}

async function pedir(ruta: string, params: Record<string, string>): Promise<Punto[]> {
  const url = `${HOST}/${ruta}?${new URLSearchParams(params)}`
  let error: unknown
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const j = (await r.json()) as { items?: { loctimestamp: string; valueedit: number | null }[] }
      return (j.items ?? [])
        .filter((x) => x.valueedit !== null && Number.isFinite(x.valueedit))
        .map((x) => ({ t: x.loctimestamp, v: x.valueedit as number }))
        .sort((a, b) => a.t.localeCompare(b.t))
    } catch (e) {
      error = e
    }
  }
  throw error
}

// Serie horaria de un punto para los últimos "dias" días locales (hoy incluido)
async function serie(mrid: number, dias: number) {
  const partes = await Promise.all(
    Array.from({ length: dias }, (_, i) => pedir('sardomcsr/pointValues', { mrid: String(mrid), ...diaEcuador(dias - 1 - i) }).catch(() => [] as Punto[])),
  )
  return partes.flat()
}

async function energia(ruta: string, dias: number) {
  const partes = await Promise.all(
    Array.from({ length: dias }, (_, i) => {
      const { fechaInicio, fechaFin, fecha } = diaEcuador(dias - 1 - i)
      return pedir(ruta, { fechaInicio, fechaFin, fecha }).catch(() => [] as Punto[])
    }),
  )
  return partes.flat()
}

const ultimo = (s: Punto[]) => s[s.length - 1] ?? null
const promedioUltimas = (s: Punto[], horas: number) => {
  if (!s.length) return null
  const corte = Date.parse(s[s.length - 1].t) - horas * 3600e3
  const v = s.filter((p) => Date.parse(p.t) > corte).map((p) => p.v)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}
// Ritmo de cambio (m/día) entre la última lectura y la de hace "horas"
const ritmo = (s: Punto[], horas: number) => {
  const u = ultimo(s)
  if (!u) return null
  const objetivo = Date.parse(u.t) - horas * 3600e3
  const previo = [...s].reverse().find((p) => Date.parse(p.t) <= objetivo)
  if (!previo) return null
  const dias = (Date.parse(u.t) - Date.parse(previo.t)) / 86400e3
  return dias > 0 ? (u.v - previo.v) / dias : null
}

export async function leerCelec() {
  const [cota, caudalMazar, unidadesMazar, amaluza, cuencaPaute, cocaCaudal, cocaUnidades, eMazar, eMolino, eSop, eCoca] = await Promise.all([
    serie(PUNTOS.mazarCota, 4),
    serie(PUNTOS.mazarCaudal, 3),
    serie(PUNTOS.mazarUnidades, 1),
    serie(PUNTOS.amaluzaCota, 1),
    serie(PUNTOS.pauteCuenca, 3),
    serie(PUNTOS.cocaCaudal, 2),
    serie(PUNTOS.cocaUnidades, 1),
    energia(ENERGIA.mazar, 2),
    energia(ENERGIA.molino, 2),
    energia(ENERGIA.sopladora, 2),
    energia(ENERGIA.coca, 2),
  ])
  if (!cota.length) throw new Error('CELEC no devolvió la cota de Mazar')

  const ultimaHora = (s: Punto[]) => ultimo(s)?.v ?? null
  const pauteMW = [eMazar, eMolino, eSop].map(ultimaHora).reduce<number>((a, b) => a + (b ?? 0), 0)
  const r24 = ritmo(cota, 24)
  const r72 = ritmo(cota, 72)
  const ritmoBase = r72 ?? r24
  const u = ultimo(cota)!
  const diasACritica = ritmoBase !== null && ritmoBase < 0 && u.v > 2115 ? (u.v - 2115) / -ritmoBase : null

  return {
    url: 'https://generacioncsr.celec.gob.ec/graficasproduccionCELEC/',
    mazar: {
      cota: u.v,
      hora: u.t,
      ritmo24h: r24, // m/día
      ritmo72h: r72,
      diasACritica,
      caudalAhora: ultimaHora(caudalMazar),
      caudal24h: promedioUltimas(caudalMazar, 24),
      caudal72h: promedioUltimas(caudalMazar, 72),
      unidades: ultimaHora(unidadesMazar),
      serieCota: cota, // horario, ~4 días
    },
    amaluzaCota: ultimaHora(amaluza),
    cuencaPaute24h: promedioUltimas(cuencaPaute, 24),
    coca: {
      caudalAhora: ultimaHora(cocaCaudal),
      caudal6h: promedioUltimas(cocaCaudal, 6),
      caudal24h: promedioUltimas(cocaCaudal, 24),
      unidades: ultimaHora(cocaUnidades),
      mwAhora: ultimaHora(eCoca),
      mw24h: promedioUltimas(eCoca, 24),
      serieCaudal: cocaCaudal,
    },
    paute: {
      mwAhora: Math.round(pauteMW),
      mazarMW: ultimaHora(eMazar),
      molinoMW: ultimaHora(eMolino),
      sopladoraMW: ultimaHora(eSop),
      mw24h: [eMazar, eMolino, eSop].map((s) => promedioUltimas(s, 24) ?? 0).reduce((a, b) => a + b, 0),
    },
  }
}
