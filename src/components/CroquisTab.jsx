import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabaseClient.js'
import MesaVisual from './MesaVisual.jsx'

// Medidas reales de la imagen del croquis (public/croquis-salon.png)
const IMG_W = 1226
const IMG_H = 912
// Escala del croquis: pixeles de la imagen por metro (columna central: 9.6 m de ancho)
const PX_M_X = 263 / 9.6
const PX_M_Y = 318 / 11.15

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

// Dibujo de la pista: patrón de medios círculos en blanco y negro
function PistaVisual({ ancho, largo }) {
  const W = ancho * 10
  const H = largo * 10
  const s = 9 // módulo del patrón (0.9 m)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
      <defs>
        <pattern id="patron-pista" width={s * 2} height={s} patternUnits="userSpaceOnUse">
          <rect width={s * 2} height={s} fill="#fff" />
          {/* medio círculo que cuelga del borde de arriba */}
          <path d={`M0 0 A${s / 2} ${s / 2} 0 0 0 ${s} 0 Z`} fill="#000" />
          {/* medio círculo apoyado en el borde de abajo */}
          <path d={`M${s} ${s} A${s / 2} ${s / 2} 0 0 1 ${s * 2} ${s} Z`} fill="#000" />
        </pattern>
      </defs>
      <rect width={W} height={H} fill="url(#patron-pista)" stroke="#333" strokeWidth="2.5" />
    </svg>
  )
}

export default function CroquisTab() {
  const [mesas, setMesas] = useState([])
  const [elementos, setElementos] = useState([])
  const [graduados, setGraduados] = useState([])
  const [asientos, setAsientos] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  // Lo seleccionado o lo que se va a colocar: { tipo: 'mesa' | 'elemento', id }
  const [seleccion, setSeleccion] = useState(null)
  const [colocando, setColocando] = useState(null)
  const [nuevo, setNuevo] = useState({ nombre: '', ancho_m: '', largo_m: '' })
  const planoRef = useRef(null)
  const dragRef = useRef(null)

  async function load() {
    setLoading(true)
    const [mesasRes, elemRes, gradRes, asientosRes] = await Promise.all([
      supabase.from('mesas').select('*'),
      supabase.from('elementos_croquis').select('*'),
      supabase.from('graduados').select('id, nombre').order('nombre', { ascending: true }),
      supabase.from('asientos_mesa').select('*'),
    ])
    const err = mesasRes.error || elemRes.error || gradRes.error || asientosRes.error
    setError(err ? err.message : null)
    const ordenadas = (mesasRes.data || []).sort(
      (a, b) => Number(numeroMesa(a)) - Number(numeroMesa(b)) || a.nombre.localeCompare(b.nombre)
    )
    setMesas(ordenadas)
    setElementos(elemRes.data || [])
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

  const colocada = (x) => x.pos_x != null && x.pos_y != null
  const mesasSinColocar = mesas.filter((m) => !colocada(m))
  const elementosSinColocar = elementos.filter((el) => !colocada(el))

  const esSel = (tipo, id) => seleccion?.tipo === tipo && seleccion?.id === id
  const mesaSel = seleccion?.tipo === 'mesa' ? mesas.find((m) => m.id === seleccion.id) : null
  const elemSel =
    seleccion?.tipo === 'elemento' ? elementos.find((el) => el.id === seleccion.id) : null

  const tabla = (tipo) => (tipo === 'mesa' ? 'mesas' : 'elementos_croquis')

  // Convierte un punto de la pantalla a porcentaje dentro del croquis
  function aPorcentaje(clientX, clientY) {
    const rect = planoRef.current.getBoundingClientRect()
    const x = ((clientX - rect.left) / rect.width) * 100
    const y = ((clientY - rect.top) / rect.height) * 100
    return { x: Math.min(Math.max(x, 0), 100), y: Math.min(Math.max(y, 0), 100) }
  }

  async function guardar(tipo, id, cambios) {
    const { error: err } = await supabase.from(tabla(tipo)).update(cambios).eq('id', id)
    if (err) {
      alert('No se pudo guardar: ' + err.message)
      load()
    }
  }

  function actualizarLocal(tipo, id, cambios) {
    const set = tipo === 'mesa' ? setMesas : setElementos
    set((prev) => prev.map((x) => (x.id === id ? { ...x, ...cambios } : x)))
  }

  // ---- Arrastrar (funciona con mouse y con el dedo) ----
  function handlers(tipo, id) {
    return {
      onClick: (e) => e.stopPropagation(),
      onPointerDown: (e) => {
        e.stopPropagation()
        e.currentTarget.setPointerCapture(e.pointerId)
        dragRef.current = { tipo, id, x0: e.clientX, y0: e.clientY, movida: false }
      },
      onPointerMove: (e) => {
        const d = dragRef.current
        if (!d || d.id !== id) return
        if (!d.movida && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return
        d.movida = true
        const p = aPorcentaje(e.clientX, e.clientY)
        actualizarLocal(tipo, id, { pos_x: p.x, pos_y: p.y })
      },
      onPointerUp: (e) => {
        const d = dragRef.current
        dragRef.current = null
        if (!d || d.id !== id) return
        if (d.movida) {
          const p = aPorcentaje(e.clientX, e.clientY)
          const cambios = { pos_x: redondear(p.x), pos_y: redondear(p.y) }
          actualizarLocal(tipo, id, cambios)
          guardar(tipo, id, cambios)
        } else {
          setColocando(null)
          setSeleccion((s) => (s?.tipo === tipo && s?.id === id ? null : { tipo, id }))
        }
      },
      onPointerCancel: () => (dragRef.current = null),
    }
  }

  // ---- Tocar el croquis para colocar algo ----
  function onClickPlano(e) {
    if (!colocando) {
      setSeleccion(null)
      return
    }
    const p = aPorcentaje(e.clientX, e.clientY)
    const cambios = { pos_x: redondear(p.x), pos_y: redondear(p.y) }
    actualizarLocal(colocando.tipo, colocando.id, cambios)
    guardar(colocando.tipo, colocando.id, cambios)
    setSeleccion(colocando)
    setColocando(null)
  }

  function rotar(tipo, x) {
    const rotacion = ((x.rotacion || 0) + 90) % 360
    actualizarLocal(tipo, x.id, { rotacion })
    guardar(tipo, x.id, { rotacion })
  }

  function quitarDelCroquis(tipo, x) {
    const cambios = { pos_x: null, pos_y: null }
    actualizarLocal(tipo, x.id, cambios)
    guardar(tipo, x.id, cambios)
    setSeleccion(null)
  }

  function cambiarMedida(el, campo, valor) {
    const n = Number(valor)
    if (!n || n <= 0) return
    actualizarLocal('elemento', el.id, { [campo]: n })
    guardar('elemento', el.id, { [campo]: n })
  }

  async function agregarElemento(e) {
    e.preventDefault()
    const ancho = Number(nuevo.ancho_m)
    const largo = Number(nuevo.largo_m)
    if (!nuevo.nombre.trim() || !ancho || !largo) {
      alert('Pon nombre, ancho y largo en metros.')
      return
    }
    const { error: err } = await supabase
      .from('elementos_croquis')
      .insert({ nombre: nuevo.nombre.trim(), tipo: 'otro', ancho_m: ancho, largo_m: largo })
    if (err) {
      alert('No se pudo agregar: ' + err.message)
      return
    }
    setNuevo({ nombre: '', ancho_m: '', largo_m: '' })
    load()
  }

  async function eliminarElemento(el) {
    if (!confirm(`¿Eliminar "${el.nombre}" del croquis?`)) return
    await supabase.from('elementos_croquis').delete().eq('id', el.id)
    setSeleccion(null)
    load()
  }

  const nombreColocando = colocando
    ? (colocando.tipo === 'mesa' ? mesas : elementos).find((x) => x.id === colocando.id)?.nombre
    : null

  function chip(tipo, x, subtitulo) {
    const activo = colocando?.tipo === tipo && colocando?.id === x.id
    return (
      <button
        key={x.id}
        className={`croquis-chip ${activo ? 'activo' : ''}`}
        onClick={() => {
          setSeleccion(null)
          setColocando(activo ? null : { tipo, id: x.id })
        }}
      >
        {x.nombre}
        <small>{subtitulo}</small>
      </button>
    )
  }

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
                ? `Toca el croquis donde va: ${nombreColocando}.`
                : 'Arrastra mesas, pista o DJ para moverlos. Tócalos para ver opciones.'}
            </div>

            <div className="croquis-scroll">
              <div
                ref={planoRef}
                className={`croquis-plano ${colocando ? 'colocando' : ''}`}
                onClick={onClickPlano}
              >
                {/* Elementos (pista, DJ, etc.) van debajo de las mesas */}
                {elementos.filter(colocada).map((el) => {
                  const w = (el.ancho_m * PX_M_X) / IMG_W
                  const h = (el.largo_m * PX_M_Y) / IMG_H
                  return (
                    <div
                      key={el.id}
                      className={`croquis-elemento tipo-${el.tipo} ${
                        esSel('elemento', el.id) ? 'seleccionada' : ''
                      }`}
                      style={{
                        left: `${el.pos_x}%`,
                        top: `${el.pos_y}%`,
                        width: `${w * 100}%`,
                        height: `${h * 100}%`,
                        transform: `translate(-50%, -50%) rotate(${el.rotacion || 0}deg)`,
                      }}
                      title={`${el.nombre} · ${el.ancho_m} x ${el.largo_m} m`}
                      {...handlers('elemento', el.id)}
                    >
                      {el.tipo === 'pista' && <PistaVisual ancho={el.ancho_m} largo={el.largo_m} />}
                      <span
                        className="croquis-elemento-nombre"
                        style={{ transform: `rotate(${-(el.rotacion || 0)}deg)` }}
                      >
                        {el.nombre}
                      </span>
                    </div>
                  )
                })}

                {mesas.filter(colocada).map((m) => {
                  const { w, h } = tamañoMesa(m)
                  const ocupado = ocupantesDe(m.id).reduce((s, o) => s + o.cantidad, 0)
                  return (
                    <div
                      key={m.id}
                      className={`croquis-mesa ${esSel('mesa', m.id) ? 'seleccionada' : ''}`}
                      style={{
                        left: `${m.pos_x}%`,
                        top: `${m.pos_y}%`,
                        width: `${(w / IMG_W) * 100}%`,
                        height: `${(h / IMG_H) * 100}%`,
                      }}
                      title={`${m.nombre} · ${ocupado}/${m.capacidad}`}
                      {...handlers('mesa', m.id)}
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
            {mesaSel && (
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
                  <button className="btn" onClick={() => rotar('mesa', mesaSel)}>
                    ↻ Girar
                  </button>
                  <button className="btn ghost" onClick={() => quitarDelCroquis('mesa', mesaSel)}>
                    Quitar del croquis
                  </button>
                </div>
              </div>
            )}

            {elemSel && (
              <div className="budget-panel">
                <h3>{elemSel.nombre}</h3>
                <div className="field-row">
                  <div className="field">
                    <label>Ancho (m)</label>
                    <input
                      key={`a-${elemSel.id}-${elemSel.ancho_m}`}
                      type="number"
                      step="0.1"
                      min="0.1"
                      defaultValue={elemSel.ancho_m}
                      onBlur={(e) => cambiarMedida(elemSel, 'ancho_m', e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Largo (m)</label>
                    <input
                      key={`l-${elemSel.id}-${elemSel.largo_m}`}
                      type="number"
                      step="0.1"
                      min="0.1"
                      defaultValue={elemSel.largo_m}
                      onBlur={(e) => cambiarMedida(elemSel, 'largo_m', e.target.value)}
                    />
                  </div>
                </div>
                <div className="croquis-acciones">
                  <button className="btn" onClick={() => rotar('elemento', elemSel)}>
                    ↻ Girar
                  </button>
                  <button
                    className="btn ghost"
                    onClick={() => quitarDelCroquis('elemento', elemSel)}
                  >
                    Quitar del croquis
                  </button>
                  {elemSel.tipo === 'otro' && (
                    <button className="btn ghost" onClick={() => eliminarElemento(elemSel)}>
                      Eliminar
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="budget-panel">
              <h3>Sin colocar ({mesasSinColocar.length + elementosSinColocar.length})</h3>
              {mesasSinColocar.length + elementosSinColocar.length === 0 ? (
                <p className="text-block">Todo ya está en el croquis.</p>
              ) : (
                <>
                  <p className="text-block">Elige uno y luego toca el croquis donde va.</p>
                  <div className="croquis-chips">
                    {elementosSinColocar.map((el) =>
                      chip('elemento', el, `${el.ancho_m} x ${el.largo_m} m`)
                    )}
                    {mesasSinColocar.map((m) => chip('mesa', m, etiquetaMesa(m)))}
                  </div>
                </>
              )}
            </div>

            <div className="budget-panel">
              <h3>Agregar otro elemento</h3>
              <p className="text-block">Por ejemplo: mesa de dulces, cabina de fotos, barra.</p>
              <form onSubmit={agregarElemento}>
                <div className="field">
                  <label>Nombre</label>
                  <input
                    value={nuevo.nombre}
                    onChange={(e) => setNuevo((n) => ({ ...n, nombre: e.target.value }))}
                    placeholder="Ej. Mesa de dulces"
                  />
                </div>
                <div className="field-row">
                  <div className="field">
                    <label>Ancho (m)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      value={nuevo.ancho_m}
                      onChange={(e) => setNuevo((n) => ({ ...n, ancho_m: e.target.value }))}
                    />
                  </div>
                  <div className="field">
                    <label>Largo (m)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      value={nuevo.largo_m}
                      onChange={(e) => setNuevo((n) => ({ ...n, largo_m: e.target.value }))}
                    />
                  </div>
                </div>
                <button type="submit" className="btn primary">
                  + Agregar
                </button>
              </form>
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}