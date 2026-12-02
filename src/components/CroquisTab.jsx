import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabaseClient.js'
import MesaVisual from './MesaVisual.jsx'

// Medidas reales de la imagen del croquis (public/croquis-salon.png)
const IMG_W = 1226
const IMG_H = 912

// Tamaño de cada forma de mesa sobre el croquis, en pixeles de la imagen
function tamañoMesa(m) {
  if (m.tipo === 'rectangular') return { w: 145, h: 84 }
  if (m.tipo === 'cuadrada') return m.capacidad <= 8 ? { w: 70, h: 70 } : { w: 82, h: 82 }
  return { w: 74, h: 74 }
}

function etiquetaMesa(m) {
  if (m.tipo === 'cuadrada') return m.capacidad <= 8 ? 'Cuadrada chica' : 'Cuadrada grande'
  if (m.tipo === 'rectangular') return 'Rectangular'
  return 'Redonda'
}

function numeroMesa(m) {
  const match = m.nombre.match(/\d+/)
  return match ? match[0] : m.nombre
}

const PALETA = [
  '#1f4a4d',
  '#a8790f',
  '#3f7a54',
  '#b3543f',
  '#8a6108',
  '#675c4f',
  '#2f5c40',
  '#96412f',
  '#16373a',
  '#c9a227',
]

const redondear = (n) => Math.round(n * 100) / 100

export default function CroquisTab() {
  const [mesas, setMesas] = useState([])
  const [graduados, setGraduados] = useState([])
  const [asientos, setAsientos] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [seleccion, setSeleccion] = useState(null) // id de la mesa seleccionada
  const [colocando, setColocando] = useState(null) // id de la mesa que se va a colocar con un toque
  const planoRef = useRef(null)
  const dragRef = useRef(null)

  async function load() {
    setLoading(true)
    const [mesasRes, gradRes, asientosRes] = await Promise.all([
      supabase.from('mesas').select('*'),
      supabase.from('graduados').select('id, nombre').order('nombre', { ascending: true }),
      supabase.from('asientos_mesa').select('*'),
    ])
    const err = mesasRes.error || gradRes.error || asientosRes.error
    setError(err ? err.message : null)
    const ordenadas = (mesasRes.data || []).sort(
      (a, b) => Number(numeroMesa(a)) - Number(numeroMesa(b)) || a.nombre.localeCompare(b.nombre)
    )
    setMesas(ordenadas)
    setGraduados(gradRes.data || [])
    setAsientos(asientosRes.data || [])
    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [])

  // Mismos colores por graduado que en la pestaña Mesas
  const colorPorGraduado = useMemo(() => {
    const map = {}
    graduados.forEach((g, i) => {
      map[g.id] = PALETA[i % PALETA.length]
    })
    return map
  }, [graduados])

  const nombrePorGraduado = useMemo(() => {
    const map = {}
    graduados.forEach((g) => {
      map[g.id] = g.nombre
    })
    return map
  }, [graduados])

  function ocupantesDe(mesaId) {
    return asientos
      .filter((a) => a.mesa_id === mesaId)
      .map((a) => ({
        id: a.id,
        nombre: nombrePorGraduado[a.graduado_id] || '(graduado eliminado)',
        cantidad: a.cantidad,
        color: colorPorGraduado[a.graduado_id] || '#999',
      }))
  }

  function filledDe(m) {
    const filled = new Array(m.capacidad).fill(null)
    let idx = 0
    ocupantesDe(m.id).forEach((o) => {
      for (let s = 0; s < o.cantidad && idx < m.capacidad; s++, idx++) filled[idx] = { color: o.color }
    })
    return filled
  }

  const colocadas = mesas.filter((m) => m.pos_x != null && m.pos_y != null)
  const sinColocar = mesas.filter((m) => m.pos_x == null || m.pos_y == null)
  const mesaSel = mesas.find((m) => m.id === seleccion) || null

  // Convierte un punto de la pantalla a porcentaje dentro del croquis
  function aPorcentaje(clientX, clientY) {
    const rect = planoRef.current.getBoundingClientRect()
    const x = ((clientX - rect.left) / rect.width) * 100
    const y = ((clientY - rect.top) / rect.height) * 100
    return { x: Math.min(Math.max(x, 0), 100), y: Math.min(Math.max(y, 0), 100) }
  }

  async function guardar(id, cambios) {
    const { error: err } = await supabase.from('mesas').update(cambios).eq('id', id)
    if (err) {
      alert('No se pudo guardar: ' + err.message)
      load()
    }
  }

  function actualizarLocal(id, cambios) {
    setMesas((prev) => prev.map((m) => (m.id === id ? { ...m, ...cambios } : m)))
  }

  // ---- Arrastrar mesas (funciona con mouse y con el dedo) ----
  function onPointerDown(e, m) {
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { id: m.id, x0: e.clientX, y0: e.clientY, movida: false }
  }

  function onPointerMove(e, m) {
    const d = dragRef.current
    if (!d || d.id !== m.id) return
    if (!d.movida && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return
    d.movida = true
    const p = aPorcentaje(e.clientX, e.clientY)
    actualizarLocal(m.id, { pos_x: p.x, pos_y: p.y })
  }

  function onPointerUp(e, m) {
    const d = dragRef.current
    dragRef.current = null
    if (!d || d.id !== m.id) return
    if (d.movida) {
      const p = aPorcentaje(e.clientX, e.clientY)
      const cambios = { pos_x: redondear(p.x), pos_y: redondear(p.y) }
      actualizarLocal(m.id, cambios)
      guardar(m.id, cambios)
    } else {
      setColocando(null)
      setSeleccion((s) => (s === m.id ? null : m.id))
    }
  }

  // ---- Tocar el croquis para colocar una mesa ----
  function onClickPlano(e) {
    if (!colocando) {
      setSeleccion(null)
      return
    }
    const p = aPorcentaje(e.clientX, e.clientY)
    const cambios = { pos_x: redondear(p.x), pos_y: redondear(p.y) }
    actualizarLocal(colocando, cambios)
    guardar(colocando, cambios)
    setSeleccion(colocando)
    setColocando(null)
  }

  function rotar(m) {
    const rotacion = ((m.rotacion || 0) + 90) % 360
    actualizarLocal(m.id, { rotacion })
    guardar(m.id, { rotacion })
  }

  function quitarDelCroquis(m) {
    const cambios = { pos_x: null, pos_y: null }
    actualizarLocal(m.id, cambios)
    guardar(m.id, cambios)
    setSeleccion(null)
  }

  const mesaColocando = mesas.find((m) => m.id === colocando)

  return (
    <div>
      <div className="section-head">
        <h2 className="section-title">
          <span className="divider-mark">✦</span>Croquis del salón
        </h2>
        <button className="btn" onClick={load}>
          Actualizar
        </button>
      </div>

      {error && <div className="error-banner">{error}</div>}

      {loading ? (
        <div className="loading">Cargando…</div>
      ) : (
        <div className="croquis-layout">
          <div>
            <div className={`croquis-aviso ${colocando ? 'activo' : ''}`}>
              {colocando
                ? `Toca el croquis donde va la ${mesaColocando?.nombre}.`
                : 'Arrastra una mesa para moverla. Tócala para ver quién se sienta ahí.'}
            </div>

            <div className="croquis-scroll">
              <div
                ref={planoRef}
                className={`croquis-plano ${colocando ? 'colocando' : ''}`}
                onClick={onClickPlano}
              >
                {colocadas.map((m) => {
                  const { w, h } = tamañoMesa(m)
                  const ocupado = ocupantesDe(m.id).reduce((s, o) => s + o.cantidad, 0)
                  return (
                    <div
                      key={m.id}
                      className={`croquis-mesa ${seleccion === m.id ? 'seleccionada' : ''}`}
                      style={{
                        left: `${m.pos_x}%`,
                        top: `${m.pos_y}%`,
                        width: `${(w / IMG_W) * 100}%`,
                        height: `${(h / IMG_H) * 100}%`,
                      }}
                      title={`${m.nombre} · ${ocupado}/${m.capacidad}`}
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => onPointerDown(e, m)}
                      onPointerMove={(e) => onPointerMove(e, m)}
                      onPointerUp={(e) => onPointerUp(e, m)}
                      onPointerCancel={() => (dragRef.current = null)}
                    >
                      <div
                        className="croquis-mesa-forma"
                        style={{ transform: `rotate(${m.rotacion || 0}deg)` }}
                      >
                        <MesaVisual tipo={m.tipo} capacidad={m.capacidad} filled={filledDe(m)} />
                      </div>
                      <span className="croquis-mesa-num">{numeroMesa(m)}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          <aside className="croquis-panel">
            {mesaSel ? (
              <div className="budget-panel">
                <h3>{mesaSel.nombre}</h3>
                <p className="text-block">
                  {etiquetaMesa(mesaSel)} ·{' '}
                  {ocupantesDe(mesaSel.id).reduce((s, o) => s + o.cantidad, 0)}/{mesaSel.capacidad}{' '}
                  lugares
                </p>
                {ocupantesDe(mesaSel.id).length === 0 ? (
                  <p className="text-block">Mesa vacía. Asigna gente en la pestaña Mesas.</p>
                ) : (
                  <ul className="mesa-occupant-list">
                    {ocupantesDe(mesaSel.id).map((o) => (
                      <li key={o.id}>
                        <span className="mesa-occupant-dot" style={{ background: o.color }} />
                        <span className="mesa-occupant-name">{o.nombre}</span>
                        <span className="mesa-occupant-size">({o.cantidad})</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="croquis-acciones">
                  <button className="btn" onClick={() => rotar(mesaSel)}>
                    ↻ Girar
                  </button>
                  <button className="btn ghost" onClick={() => quitarDelCroquis(mesaSel)}>
                    Quitar del croquis
                  </button>
                </div>
              </div>
            ) : null}

            <div className="budget-panel">
              <h3>Sin colocar ({sinColocar.length})</h3>
              {sinColocar.length === 0 ? (
                <p className="text-block">Todas las mesas ya están en el croquis.</p>
              ) : (
                <>
                  <p className="text-block">Elige una y luego toca el croquis donde va.</p>
                  <div className="croquis-chips">
                    {sinColocar.map((m) => (
                      <button
                        key={m.id}
                        className={`croquis-chip ${colocando === m.id ? 'activo' : ''}`}
                        onClick={() => {
                          setSeleccion(null)
                          setColocando((c) => (c === m.id ? null : m.id))
                        }}
                      >
                        {m.nombre}
                        <small>{etiquetaMesa(m)}</small>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}