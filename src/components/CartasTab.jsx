import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabaseClient.js'

const BUCKET = 'cartas'

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="11" cy="11" r="7" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  )
}

function formatFecha(f) {
  if (!f) return '—'
  return new Date(f).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })
}

export default function CartasTab() {
  const [graduados, setGraduados] = useState([])
  const [cartas, setCartas] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [search, setSearch] = useState('')
  const [estado, setEstado] = useState('todas')
  const [carreraFiltro, setCarreraFiltro] = useState('todas')
  const [subiendo, setSubiendo] = useState(null)
  const fileInput = useRef(null)
  const destino = useRef(null)

  async function load() {
    setLoading(true)
    const [gRes, cRes] = await Promise.all([
      supabase.from('graduados').select('id, nombre, carrera').order('nombre', { ascending: true }),
      supabase.from('cartas_responsivas').select('*'),
    ])
    if (gRes.error || cRes.error) {
      setError((gRes.error || cRes.error).message)
    } else {
      setGraduados(gRes.data || [])
      const mapa = {}
      for (const c of cRes.data || []) mapa[c.graduado_id] = c
      setCartas(mapa)
      setError(null)
    }
    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [])

  async function guardar(graduadoId, cambios) {
    const { error } = await supabase
      .from('cartas_responsivas')
      .upsert({ graduado_id: graduadoId, ...cambios, updated_at: new Date().toISOString() })
    if (error) {
      setError(error.message)
      return false
    }
    return true
  }

  async function toggleEnviada(g) {
    const actual = cartas[g.id]?.enviada || false
    const ok = await guardar(g.id, {
      enviada: !actual,
      fecha_envio: !actual ? new Date().toISOString() : null,
    })
    if (ok) load()
  }

  function elegirArchivo(g) {
    destino.current = g
    fileInput.current.value = ''
    fileInput.current.click()
  }

  async function subirArchivo(e) {
    const file = e.target.files?.[0]
    const g = destino.current
    if (!file || !g) return
    if (file.type !== 'application/pdf') {
      setError('Solo se pueden adjuntar archivos PDF.')
      return
    }
    setSubiendo(g.id)
    const anterior = cartas[g.id]?.archivo_path
    const path = `${g.id}/${Date.now()}.pdf`
    const { error: upErr } = await supabase.storage
      .from(BUCKET)
      .upload(path, file, { contentType: 'application/pdf' })
    if (upErr) {
      setError(upErr.message)
      setSubiendo(null)
      return
    }
    const ahora = new Date().toISOString()
    const ok = await guardar(g.id, {
      archivo_path: path,
      archivo_nombre: file.name,
      fecha_archivo: ahora,
      enviada: true,
      fecha_envio: cartas[g.id]?.fecha_envio || ahora,
    })
    if (ok && anterior) await supabase.storage.from(BUCKET).remove([anterior])
    setSubiendo(null)
    load()
  }

  async function verArchivo(c) {
    const ventana = window.open('', '_blank')
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(c.archivo_path, 600)
    if (error) {
      ventana?.close()
      setError(error.message)
      return
    }
    if (ventana) ventana.location.href = data.signedUrl
    else window.location.href = data.signedUrl
  }

  async function quitarArchivo(g) {
    const c = cartas[g.id]
    if (!c?.archivo_path) return
    if (!confirm(`¿Quitar el PDF adjunto de ${g.nombre}?`)) return
    await supabase.storage.from(BUCKET).remove([c.archivo_path])
    const ok = await guardar(g.id, { archivo_path: null, archivo_nombre: null, fecha_archivo: null })
    if (ok) load()
  }

  const carreras = useMemo(() => {
    const set = new Set(graduados.map((g) => g.carrera).filter(Boolean))
    return Array.from(set).sort()
  }, [graduados])

  const filtrados = useMemo(() => {
    const q = search.trim().toLowerCase()
    return graduados.filter((g) => {
      const enviada = cartas[g.id]?.enviada || false
      const matchNombre = g.nombre.toLowerCase().includes(q)
      const matchEstado =
        estado === 'todas' ||
        (estado === 'enviadas' && enviada) ||
        (estado === 'pendientes' && !enviada) ||
        (estado === 'sinpdf' && !cartas[g.id]?.archivo_path)
      const matchCarrera = carreraFiltro === 'todas' || g.carrera === carreraFiltro
      return matchNombre && matchEstado && matchCarrera
    })
  }, [graduados, cartas, search, estado, carreraFiltro])

  const total = graduados.length
  const enviadas = graduados.filter((g) => cartas[g.id]?.enviada).length
  const conPdf = graduados.filter((g) => cartas[g.id]?.archivo_path).length
  const hayFiltro = search || estado !== 'todas' || carreraFiltro !== 'todas'

  return (
    <div>
      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-label">Graduados</div>
          <div className="stat-value">{total}</div>
          <div className="stat-sub">cartas por recibir</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Ya la enviaron</div>
          <div className="stat-value">{enviadas}</div>
          <div className="stat-sub">de {total}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Pendientes</div>
          <div className="stat-value">{total - enviadas}</div>
          <div className="stat-sub">aún no la envían</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">PDF adjunto</div>
          <div className="stat-value">{conPdf}</div>
          <div className="stat-sub">cartas guardadas</div>
        </div>
      </div>

      <div className="section-head">
        <h2 className="section-title">
          <span className="divider-mark">✦</span>Cartas responsivas
        </h2>
      </div>

      <div className="toolbar">
        <div className="search-field">
          <SearchIcon />
          <input
            type="search"
            placeholder="Buscar por nombre…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select value={estado} onChange={(e) => setEstado(e.target.value)}>
          <option value="todas">Todas</option>
          <option value="enviadas">Ya la enviaron</option>
          <option value="pendientes">Pendientes</option>
          <option value="sinpdf">Sin PDF adjunto</option>
        </select>
        <select value={carreraFiltro} onChange={(e) => setCarreraFiltro(e.target.value)}>
          <option value="todas">Todas las carreras</option>
          {carreras.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {hayFiltro && (
          <span className="toolbar-count">
            {filtrados.length} de {total}
          </span>
        )}
      </div>

      {error && (
        <div className="error-banner" onClick={() => setError(null)}>
          {error}
        </div>
      )}

      <input
        ref={fileInput}
        type="file"
        accept="application/pdf"
        style={{ display: 'none' }}
        onChange={subirArchivo}
      />

      {loading ? (
        <div className="loading">Cargando…</div>
      ) : filtrados.length === 0 ? (
        <div className="empty">No hay resultados para esa búsqueda o filtro.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Carrera</th>
                <th>¿La envió?</th>
                <th>Fecha</th>
                <th>Carta firmada (PDF)</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map((g) => {
                const c = cartas[g.id]
                const enviada = c?.enviada || false
                return (
                  <tr key={g.id}>
                    <td data-label="Nombre">{g.nombre}</td>
                    <td data-label="Carrera">{g.carrera || '—'}</td>
                    <td data-label="¿La envió?">
                      <button
                        className={`pill ${enviada ? 'ok' : 'off'}`}
                        style={{ cursor: 'pointer', border: 'none', font: 'inherit' }}
                        onClick={() => toggleEnviada(g)}
                        title="Clic para cambiar"
                      >
                        {enviada ? 'Sí' : 'Pendiente'}
                      </button>
                    </td>
                    <td data-label="Fecha">{formatFecha(c?.fecha_envio)}</td>
                    <td data-label="Carta firmada (PDF)">
                      <div className="row-actions" style={{ flexWrap: 'wrap', gap: 6 }}>
                        {subiendo === g.id ? (
                          <span className="hint">Subiendo…</span>
                        ) : c?.archivo_path ? (
                          <>
                            <button className="btn" onClick={() => verArchivo(c)} title={c.archivo_nombre}>
                              Ver PDF
                            </button>
                            <button className="btn ghost" onClick={() => elegirArchivo(g)}>
                              Reemplazar
                            </button>
                            <button className="btn ghost" onClick={() => quitarArchivo(g)}>
                              Quitar
                            </button>
                          </>
                        ) : (
                          <button className="btn" onClick={() => elegirArchivo(g)}>
                            + Adjuntar PDF
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}