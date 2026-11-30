import { useEffect, useMemo, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { estadoCoca, horaEc, type DatosVivo } from '../model/enVivo'
import { umbrales } from '../data/sistema'

const fmt = (x: number | null | undefined, dec = 0) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : x.toLocaleString('es-EC', { minimumFractionDigits: dec, maximumFractionDigits: dec }))
const diaCorto = (f: string) => new Date(f + 'T12:00:00Z').toLocaleDateString('es-EC', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })

// Número que sube/baja con animación hasta su valor
function Contador({ valor, dec = 0 }: { valor: number; dec?: number }) {
  const [v, setV] = useState(valor)
  useEffect(() => {
    const ini = v
    const t0 = performance.now()
    let raf = 0
    const paso = (t: number) => {
      const k = Math.min(1, (t - t0) / 900)
      setV(ini + (valor - ini) * (1 - (1 - k) ** 3))
      if (k < 1) raf = requestAnimationFrame(paso)
    }
    raf = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor])
  return <>{fmt(v, dec)}</>
}

// Corte del embalse de Mazar con el nivel de agua animado
function Embalse({ cota }: { cota: number }) {
  const min = 2095
  const max = 2155
  const H = 220
  const y = (c: number) => H - ((Math.min(max, Math.max(min, c)) - min) / (max - min)) * H
  const yAgua = y(cota)
  const zona = cota <= umbrales.critica ? 'lv3' : cota <= umbrales.critica + 5 ? 'lv2' : cota <= umbrales.critica + 15 ? 'lv1' : 'lv0'
  return (
    <svg viewBox={`0 0 260 ${H + 20}`} className="embalse" role="img" aria-label={`Nivel de Mazar: ${fmt(cota, 2)} msnm`}>
      <defs>
        <clipPath id="vaso">
          <path d={`M10 0 L250 0 L210 ${H} L50 ${H} Z`} />
        </clipPath>
        <linearGradient id="agua" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--band-2)" />
          <stop offset="1" stopColor="var(--line)" />
        </linearGradient>
      </defs>
      <path d={`M10 0 L50 ${H} L210 ${H} L250 0`} fill="none" stroke="var(--axis)" strokeWidth="3" />
      <g clipPath="url(#vaso)">
        <g className="agua" style={{ transform: `translateY(${yAgua}px)` }}>
          <path className="ola" d="M-260 6 Q-227 0 -195 6 T-130 6 T-65 6 T0 6 T65 6 T130 6 T195 6 T260 6 T325 6 T390 6 V400 H-260 Z" fill="url(#agua)" opacity="0.9" />
          <path className="ola ola2" d="M-260 8 Q-227 3 -195 8 T-130 8 T-65 8 T0 8 T65 8 T130 8 T195 8 T260 8 T325 8 T390 8 V400 H-260 Z" fill="var(--band)" opacity="0.5" />
        </g>
      </g>
      {[
        { c: umbrales.maxima, t: `Máxima ${umbrales.maxima}`, col: 'var(--muted)' },
        { c: umbrales.critica, t: `Crítica ${umbrales.critica}`, col: 'var(--s3)' },
        { c: umbrales.minima, t: `Mínima ${umbrales.minima}`, col: 'var(--s3)' },
      ].map((m) => (
        <g key={m.c}>
          <line x1="0" x2="260" y1={y(m.c)} y2={y(m.c)} stroke={m.col} strokeDasharray="4 3" strokeWidth="1" />
          <text x="256" y={y(m.c) - 3} textAnchor="end" fontSize="10" fill={m.col}>{m.t}</text>
        </g>
      ))}
      <g className="marcador" style={{ transform: `translateY(${yAgua}px)` }}>
        <circle cx="130" cy="0" r="5" className={`dot ${zona}`} />
        <text x="130" y="-9" textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--ink)">{fmt(cota, 2)}</text>
      </g>
    </svg>
  )
}

function Lluvia({ datos }: { datos: NonNullable<DatosVivo['lluvia']> }) {
  return (
    <div className="grid g2" style={{ gap: 12 }}>
      {datos.map((c) => (
        <div key={c.id}>
          <div className="small" style={{ color: 'var(--ink-2)' }}>
            <b style={{ color: 'var(--ink)' }}>{c.nombre}</b> · últimos 7 días {fmt(c.pasado7, 0)} mm → próximos 7 días {fmt(c.proximos7, 0)} mm
          </div>
          <div style={{ width: '100%', height: 120 }}>
            <ResponsiveContainer>
              <BarChart data={c.dias} margin={{ top: 6, right: 4, left: -28, bottom: 0 }} barCategoryGap={2}>
                <CartesianGrid stroke="var(--grid)" vertical={false} />
                <XAxis dataKey="fecha" tickFormatter={diaCorto} tick={{ fill: 'var(--muted)', fontSize: 10 }} stroke="var(--axis)" interval={2} />
                <YAxis tick={{ fill: 'var(--muted)', fontSize: 10 }} stroke="var(--axis)" />
                <Tooltip
                  cursor={{ fill: 'var(--surface-2)' }}
                  content={({ active, payload }) =>
                    active && payload?.length ? (
                      <div className="tt">
                        <strong>{diaCorto(String(payload[0].payload.fecha))}</strong>
                        <div><span>{payload[0].payload.pronostico ? 'Pronóstico' : 'Observado'}</span><b>{fmt(Number(payload[0].value), 1)} mm</b></div>
                      </div>
                    ) : null
                  }
                />
                <Bar dataKey="mm" radius={[4, 4, 0, 0]} isAnimationActive>
                  {c.dias.map((d) => <Cell key={d.fecha} fill={d.pronostico ? 'var(--accent)' : 'var(--axis)'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      ))}
      <div className="legend" style={{ gridColumn: '1 / -1', margin: 0 }}>
        <span><span className="dot" style={{ background: 'var(--axis)' }} />Lluvia observada</span>
        <span><span className="dot" style={{ background: 'var(--accent)' }} />Pronóstico (Open-Meteo)</span>
      </div>
    </div>
  )
}

export default function TableroVivo({ vivo, cargando }: { vivo: DatosVivo | null; cargando: boolean }) {
  const ce = vivo?.celec
  const [ahora, setAhora] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 30000)
    return () => clearInterval(t)
  }, [])

  const serie = useMemo(
    () => (ce?.mazar.serieCota ?? []).map((p) => ({ t: Date.parse(p.t), v: p.v })),
    [ce],
  )

  if (!ce) {
    return (
      <div className="card live-board">
        <div className="small">{cargando ? 'Conectando con CELEC…' : 'No se pudieron leer los datos horarios de CELEC; se muestran los datos guardados.'}</div>
      </div>
    )
  }

  const m = ce.mazar
  const minutos = Math.round((ahora - Date.parse(m.hora)) / 60000)
  const ritmo = m.ritmo72h ?? m.ritmo24h
  const fechaCritica = m.diasACritica !== null ? new Date(Date.parse(m.hora) + m.diasACritica * 86400e3) : null
  const coca = estadoCoca(ce.coca)
  const cocaColor = coca.codigo === 'normal' ? 'lv0' : coca.codigo === 'bajo' ? 'lv1' : 'lv3'
  // Una marca por medianoche de Ecuador (05:00 UTC)
  const ticksDia = serie.filter((p) => new Date(p.t).getUTCHours() === 5).map((p) => p.t)
  const yMin = Math.min(umbrales.critica - 1, ...serie.map((p) => p.v)) - 0.3
  const yMax = Math.max(...serie.map((p) => p.v)) + 0.3

  return (
    <div className="card live-board">
      <div className="live-title">
        <span className="pulso" aria-hidden="true" />
        <b>En vivo · CELEC Sur</b>
        <span className="small">lectura de las {horaEc(m.hora)} ({minutos < 90 ? `hace ${minutos} min` : `hace ${Math.round(minutos / 60)} h`}) · se actualiza solo cada 15 min</span>
      </div>

      <div className="live-grid">
        <div className="live-embalse">
          <Embalse cota={m.cota} />
          <div className="small" style={{ textAlign: 'center' }}>Embalse de Mazar (msnm)</div>
        </div>

        <div className="live-kpis">
          <div className="kpi">
            <div className="label">Sobre la cota crítica</div>
            <div className="value" style={{ color: m.cota - umbrales.critica < 3 ? 'var(--s3)' : undefined }}>
              <Contador valor={m.cota - umbrales.critica} dec={2} /> m
            </div>
            <div className="sub">ritmo {fmt(ritmo, 2)} m/día (72 h) · {fmt(m.ritmo24h, 2)} m/día (24 h)</div>
          </div>
          <div className="kpi">
            <div className="label">Llega a 2.115 a este ritmo</div>
            <div className="value">{m.cota <= umbrales.critica ? 'Ya llegó' : fechaCritica ? <><Contador valor={m.diasACritica!} dec={1} /> días</> : 'No baja'}</div>
            <div className="sub">{fechaCritica ? fechaCritica.toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'America/Guayaquil' }) : 'la cota está estable o subiendo'}</div>
          </div>
          <div className="kpi">
            <div className="label">Agua que entra a Mazar</div>
            <div className="value"><Contador valor={m.caudal24h ?? 0} dec={1} /> m³/s</div>
            <div className="sub">promedio 24 h · ahora {fmt(m.caudalAhora, 1)} · {fmt(m.unidades)} de 2 turbinas</div>
          </div>
          <div className="kpi">
            <div className="label">Complejo Paute generando</div>
            <div className="value"><Contador valor={ce.paute.mwAhora} /> MW</div>
            <div className="sub">Mazar {fmt(ce.paute.mazarMW)} · Molino {fmt(ce.paute.molinoMW)} · Sopladora {fmt(ce.paute.sopladoraMW)}</div>
          </div>
          <div className="kpi">
            <div className="label">Coca Codo Sinclair</div>
            <div className="value"><Contador valor={ce.coca.mwAhora ?? 0} /> MW</div>
            <div className="sub"><span className="status" style={{ fontSize: 12.5 }}><span className={`dot ${cocaColor}`} />{coca.texto}</span> · río {fmt(ce.coca.caudalAhora)} m³/s · {fmt(ce.coca.unidades)} de 8 unidades</div>
          </div>
          {vivo?.cenace && (
            <div className="kpi">
              <div className="label">Demanda nacional ahora</div>
              <div className="value"><Contador valor={vivo.cenace.demandaActualMW} /> MW</div>
              <div className="sub">máx. hoy {fmt(vivo.cenace.demandaMaxHoyMW)} · importación {fmt(vivo.cenace.importacionActualMW)} MW (CENACE)</div>
            </div>
          )}
        </div>
      </div>

      <div className="grid g2" style={{ marginTop: 8 }}>
        <div>
          <div className="small" style={{ color: 'var(--ink-2)' }}><b style={{ color: 'var(--ink)' }}>Cota de Mazar, hora por hora</b> (últimos días, CELEC)</div>
          <div style={{ width: '100%', height: 170 }}>
            <ResponsiveContainer>
              <AreaChart data={serie} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                <defs>
                  <linearGradient id="gCota" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0" stopColor="var(--line)" stopOpacity={0.35} />
                    <stop offset="1" stopColor="var(--line)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--grid)" vertical={false} />
                <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} scale="time" ticks={ticksDia} tickFormatter={(t) => new Date(t).toLocaleDateString('es-EC', { weekday: 'short', day: 'numeric', timeZone: 'America/Guayaquil' })} tick={{ fill: 'var(--muted)', fontSize: 10 }} stroke="var(--axis)" />
                <YAxis domain={[yMin, yMax]} tickFormatter={(v) => v.toFixed(0)} tick={{ fill: 'var(--muted)', fontSize: 10 }} stroke="var(--axis)" allowDataOverflow />
                <Tooltip content={({ active, payload }) => active && payload?.length ? (
                  <div className="tt"><strong>{new Date(Number(payload[0].payload.t)).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</strong><div><span>Cota</span><b>{fmt(Number(payload[0].value), 2)} msnm</b></div></div>
                ) : null} />
                <ReferenceLine y={umbrales.critica} stroke="var(--s3)" strokeDasharray="4 3" label={{ value: 'Crítica 2115', fill: 'var(--s3)', fontSize: 10, position: 'insideBottomLeft' }} />
                <Area dataKey="v" stroke="var(--line)" strokeWidth={2} fill="url(#gCota)" dot={false} isAnimationActive animationDuration={1200} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div>{vivo?.lluvia ? <Lluvia datos={vivo.lluvia} /> : <div className="small">Pronóstico de lluvia no disponible.</div>}</div>
      </div>

      <p className="small" style={{ marginTop: 6, marginBottom: 0 }}>
        Fuentes oficiales: <a href={ce.url} target="_blank" rel="noreferrer">CELEC · gráficas de producción</a> (cada hora) y{' '}
        <a href="https://www.cenace.gob.ec/info-operativa/InformacionOperativa.htm" target="_blank" rel="noreferrer">CENACE</a> (cada 30 min). Lluvia: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>.
        Amaluza (Paute-Molino): {fmt(ce.amaluzaCota, 2)} msnm.
      </p>
    </div>
  )
}
