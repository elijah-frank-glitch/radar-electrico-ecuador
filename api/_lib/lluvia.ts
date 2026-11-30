// Lluvia observada (7 días) y pronosticada (7 días) en las cuencas que alimentan a Mazar y a Coca Codo.
// Fuente: Open-Meteo (modelos meteorológicos globales, gratuito, sin clave). https://open-meteo.com/

export const CUENCAS = [
  { id: 'paute', nombre: 'Cuenca del Paute (Mazar)', lat: -2.85, lon: -78.75 },
  { id: 'coca', nombre: 'Cuenca del Coca (Coca Codo)', lat: -0.2, lon: -77.75 },
] as const

export type LluviaCuenca = {
  id: string
  nombre: string
  dias: { fecha: string; mm: number; pronostico: boolean }[]
  pasado7: number
  proximos7: number
}

export async function leerLluvia(): Promise<LluviaCuenca[]> {
  const qs = new URLSearchParams({
    latitude: CUENCAS.map((c) => c.lat).join(','),
    longitude: CUENCAS.map((c) => c.lon).join(','),
    daily: 'precipitation_sum',
    past_days: '7',
    forecast_days: '8',
    timezone: 'America/Guayaquil',
  })
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?${qs}`, { signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(`Open-Meteo HTTP ${r.status}`)
  const j = (await r.json()) as { daily: { time: string[]; precipitation_sum: (number | null)[] } }[]
  const hoy = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10)
  return CUENCAS.map((c, i) => {
    const d = j[i].daily
    const dias = d.time.map((f, k) => ({ fecha: f, mm: Math.round((d.precipitation_sum[k] ?? 0) * 10) / 10, pronostico: f > hoy }))
    const suma = (xs: typeof dias) => Math.round(xs.reduce((a, x) => a + x.mm, 0) * 10) / 10
    return { id: c.id, nombre: c.nombre, dias, pasado7: suma(dias.filter((x) => x.fecha < hoy).slice(-7)), proximos7: suma(dias.filter((x) => x.pronostico).slice(0, 7)) }
  })
}
