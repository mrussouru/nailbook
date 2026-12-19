import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { dineroProducto } from '../utils/productos';
import './ProductosVentas.css';

export default function VentaProductoTurnoTamara({ seleccion, onChange, disabled, clienteId }) {
  const [productos, setProductos] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const activada = seleccion !== null;
  useEffect(() => {
    let vigente = true;
    if (!activada) return;
    setCargando(true); setError('');
    (async () => {
      try {
        const { data, error } = await supabase.from('productos').select('id,nombre,precio_actual').eq('activo', true).order('nombre');
        if (error) throw error;
        if (vigente) setProductos(data || []);
      } catch (e) { if (vigente) setError(`No se pudieron cargar los productos: ${e.message}`); }
      finally { if (vigente) setCargando(false); }
    })();
    return () => { vigente = false; };
  }, [activada, revision]);
  const producto = productos.find(p => p.id === seleccion?.producto_id);
  return <section className="productos-v1" aria-label="Venta de productos"><div className="pv-card">
    <h3>Venta de productos</h3>
    <fieldset disabled={disabled}>
      {!activada ? <><p>Sin productos vendidos</p><button type="button" disabled={!clienteId} onClick={() => onChange({ producto_id: '', cantidad: '1' })}>Agregar producto</button>
        {!clienteId && <p className="pv-muted">El turno necesita una clienta vinculada para agregar una venta.</p>}</> : <>
        {cargando && <p role="status">Cargando productos…</p>}
        {error && <p role="alert" className="pv-error">{error} <button type="button" onClick={() => setRevision(r => r + 1)}>Reintentar catálogo</button></p>}
        <div className="pv-grid"><label>Producto vendido<select value={seleccion.producto_id} disabled={cargando || !!error} onChange={e => onChange({ ...seleccion, producto_id: e.target.value })}>
          <option value="">Elegir producto</option>{productos.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select></label><label>Cantidad de productos<input inputMode="numeric" value={seleccion.cantidad} onChange={e => onChange({ ...seleccion, cantidad: e.target.value })} /></label></div>
        {producto && <p>Precio actual de referencia: <strong>{dineroProducto(producto.precio_actual)}</strong> por unidad.</p>}
        {!cargando && !error && !productos.length && <p>No hay productos activos. Quitá la venta para completar sin productos.</p>}
        <button type="button" onClick={() => onChange(null)}>Quitar producto</button>
      </>}
    </fieldset>
  </div></section>;
}
