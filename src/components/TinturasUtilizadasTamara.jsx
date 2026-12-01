import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { etiquetaTintura, unidades } from '../utils/tinturasTamara';
import './TinturasTamara.css';

export default function TinturasUtilizadasTamara({ compatible, turnoId, completado, filas, setFilas, sinTinturas, setSinTinturas, disabled }) {
  const [productos, setProductos] = useState([]);
  const [historial, setHistorial] = useState([]);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let vigente = true;
    if (!completado && !compatible) { setCargando(false); return; }
    setCargando(true); setError('');
    const consulta = completado
      ? supabase.rpc('historial_tinturas_tamara', { p_turno_id: turnoId, p_limite: 100 })
      : supabase.rpc('listar_tinturas_tamara');
    Promise.resolve(consulta).then(({ data, error }) => {
      if (!vigente) return;
      if (error) throw error;
      if (completado) setHistorial(data || []);
      else setProductos((data || []).filter(p => p.activa));
    }).catch(e => { if (vigente) setError(e.message || 'No se pudieron cargar las tinturas.'); })
      .finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
  }, [turnoId, compatible, completado, revision]);
  if (!completado && !compatible) return null;
  return <section className="tinturas" aria-label="Tinturas utilizadas">
    <div className="tarjeta">
      <h3>Tinturas utilizadas{!completado && ' — opcional'}</h3>
      {cargando && <p role="status">Cargando tinturas…</p>}
      {error && <div role="alert" className="error">{error} <button type="button" onClick={() => setRevision(r => r + 1)}>Reintentar carga</button></div>}
      {completado ? <>
        {!cargando && !error && !historial.some(m => m.tipo === 'consumo_servicio') && <p>No hay consumos de tinturas registrados para esta atención.</p>}
        {historial.filter(m => m.tipo === 'consumo_servicio').map(m => <p key={m.movimiento_id}>{etiquetaTintura(m)}: <strong>{unidades(-m.cantidad)} u.</strong></p>)}
      </> : <>
        <p className="muted">Podés completar sin tinturas. Confirmá esa elección o registrá los productos utilizados.</p>
        <label className="check"><input type="checkbox" checked={sinTinturas} disabled={disabled}
          onChange={e => { if (e.target.checked && filas.length && !window.confirm('¿Quitar las tinturas seleccionadas y completar sin tinturas?')) return; setSinTinturas(e.target.checked); if (e.target.checked) setFilas([]); }} />No utilicé tinturas</label>
        {!sinTinturas && filas.map((fila, i) => {
          const producto = productos.find(p => p.id === fila.tintura_id);
          const cantidad = Number(String(fila.cantidad).replace(',', '.'));
          const saldo = producto ? Number(producto.stock_actual) - (Number.isFinite(cantidad) ? cantidad : 0) : null;
          const cambiar = patch => setFilas(actual => actual.map((f, j) => i === j ? { ...f, ...patch } : f));
          return <div className="tarjeta" key={i}>
            <label>Tintura {i + 1}<select aria-label={`Tintura ${i + 1}`} value={fila.tintura_id} disabled={disabled || cargando || Boolean(error)} onChange={e => cambiar({ tintura_id: e.target.value })}>
              <option value="">Seleccionar tintura</option>
              {productos.filter(p => p.id === fila.tintura_id || !filas.some(f => f.tintura_id === p.id)).map(p => <option key={p.id} value={p.id}>{etiquetaTintura(p)}</option>)}
            </select></label>
            <label>Unidades utilizadas<input aria-label={`Unidades tintura ${i + 1}`} inputMode="decimal" value={fila.cantidad} disabled={disabled} onChange={e => cambiar({ cantidad: e.target.value })} /></label>
            <div className="rapidos">{['0.25', '0.5', '0.75', '1'].map(n => <button type="button" key={n} disabled={disabled} onClick={() => cambiar({ cantidad: n })}>{n}</button>)}</div>
            {producto && <p className="muted">{etiquetaTintura(producto)}</p>}
            {producto && <p>Disponible: {unidades(producto.stock_actual)} u. · Después: {unidades(saldo)} u.</p>}
            {saldo < 0 && <p className="aviso">El stock quedará negativo. Podés completar y revisar luego el inventario.</p>}
            <button type="button" disabled={disabled} onClick={() => setFilas(actual => actual.filter((_, j) => i !== j))}>Quitar tintura</button>
          </div>;
        })}
        {!sinTinturas && <button type="button" disabled={disabled || cargando || Boolean(error) || filas.length >= productos.length} onClick={() => setFilas(f => [...f, { tintura_id: '', cantidad: '0.5' }])}>Agregar tintura</button>}
        {!cargando && !error && !productos.length && <p>No hay tinturas activas. Podés crearlas en Tinturas o indicar que no utilizaste tinturas.</p>}
      </>}
    </div>
  </section>;
}
