import { useState } from 'react'
import { supabase } from '../lib/supabaseClient.js'

// Formas que se pueden elegir y su capacidad típica.
// En la base de datos las dos cuadradas se guardan como tipo 'cuadrada';
// la diferencia entre chica y grande es la capacidad.
const FORMAS = {
  circular: { label: 'Redonda', tipo: 'circular', capacidad: 9 },
  rectangular: { label: 'Rectangular', tipo: 'rectangular', capacidad: 12 },
  cuadrada_grande: { label: 'Cuadrada grande', tipo: 'cuadrada', capacidad: 12 },
  cuadrada_chica: { label: 'Cuadrada chica', tipo: 'cuadrada', capacidad: 8 },
}

function formaDesdeMesa(mesa) {
  if (mesa.tipo === 'cuadrada') return mesa.capacidad <= 8 ? 'cuadrada_chica' : 'cuadrada_grande'
  return mesa.tipo === 'rectangular' ? 'rectangular' : 'circular'
}

export default function MesaModal({ mesa, onClose, onSaved }) {
  const [form, setForm] = useState(
    mesa
      ? { ...mesa, forma: formaDesdeMesa(mesa) }
      : { nombre: '', forma: 'circular', capacidad: 9 }
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const isEdit = Boolean(mesa)

  function update(field, value) {
    setForm((f) => {
      const next = { ...f, [field]: value }
      // Al cambiar la forma, pone la capacidad típica (se puede ajustar después)
      if (field === 'forma') {
        next.capacidad = FORMAS[value].capacidad
      }
      return next
    })
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!form.nombre.trim()) {
      setError('El nombre es obligatorio.')
      return
    }
    setSaving(true)
    setError(null)

    const payload = {
      nombre: form.nombre.trim(),
      tipo: FORMAS[form.forma].tipo,
      capacidad: Number(form.capacidad) || 1,
    }

    const query = isEdit
      ? supabase.from('mesas').update(payload).eq('id', mesa.id)
      : supabase.from('mesas').insert(payload)

    const { error: err } = await query
    setSaving(false)
    if (err) {
      setError(err.message)
      return
    }
    onSaved()
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="close-x" onClick={onClose}>
          ×
        </button>
        <h3 className="modal-title">{isEdit ? 'Editar mesa' : 'Nueva mesa'}</h3>

        {error && <div className="error-banner">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label>Nombre *</label>
            <input
              value={form.nombre}
              onChange={(e) => update('nombre', e.target.value)}
              placeholder="Ej. Mesa 1"
              autoFocus
            />
          </div>

          <div className="field-row">
            <div className="field">
              <label>Forma</label>
              <select value={form.forma} onChange={(e) => update('forma', e.target.value)}>
                {Object.entries(FORMAS).map(([key, f]) => (
                  <option key={key} value={key}>
                    {f.label} ({f.capacidad})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Capacidad (asientos)</label>
              <input
                type="number"
                min="1"
                value={form.capacidad}
                onChange={(e) => update('capacidad', e.target.value)}
              />
            </div>
          </div>

          <div className="modal-actions">
            <button type="button" className="btn ghost" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn primary" disabled={saving}>
              {saving ? 'Guardando…' : isEdit ? 'Guardar cambios' : 'Agregar mesa'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}