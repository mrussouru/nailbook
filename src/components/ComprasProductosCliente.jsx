import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { useUsuario } from '../context/UsuarioContext';
import { dineroProducto as dinero, fechaVenta, importesVenta } from '../utils/productos';
import './ProductosVentas.css';

export default function ComprasProductosCliente({ clienteId }) {
  const { usuario } = useUsuario();
  const [filas, setFilas] = useState([]);
  const [pagina, setPagina] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let vigente = true;
    if (usuario?.rol !== 'dueno') return;
    setCargando(true); setError('');
    (async () => {
      try {
        const { data, error } = await supabase.from('ventas_productos').select('*,productos(nombre)')
          .eq('cliente_id', clienteId).order('fecha_venta', { ascending: false }).order('id').range(pagina * 20, pagina * 20 + 20);
        if (error) throw error;
        if (vigente) setFilas(data);
      } catch (e) { if (vigente) setError(`No se pudieron cargar las compras: ${e.message}`); }
      finally { if (vigente) setCargando(false); }
    })();
    return () => { vigente = false; };
  }, [clienteId, pagina, revision, usuario?.rol]);
  if (usuario?.rol !== 'dueno') return null;
  return <section className="productos-v1" aria-label="Compras de productos"><div className="pv-card">
    <h3>Compras de productos</h3>
    {cargando ? <p role="status">Cargando compras…</p> : error ? <div role="alert" className="pv-error">{error} <button onClick={() => setRevision(r => r + 1)}>Reintentar</button></div> : <>
      {!filas.length && <p>Sin compras de productos en esta página.</p>}
      {filas.slice(0, 20).map(v => <article key={v.id} className={`pv-card ${v.anulada ? 'pv-anulada' : ''}`}>
        <div className="pv-row"><strong>{v.productos?.nombre || 'Producto'}</strong><span className="pv-state">{v.anulada ? 'Anulada' : 'Vigente'}</span></div>
        <p>{fechaVenta(v.fecha_venta)} · {v.cantidad} unidad(es) · Total pagado: {dinero(importesVenta(v).total)}</p>
        {v.anulada && <p className="pv-muted">Anulación: {v.motivo_anulacion}</p>}
      </article>)}
    </>}
    <div className="pv-row"><button disabled={cargando || pagina === 0} onClick={() => setPagina(p => p - 1)}>Anterior</button><span>Página {pagina + 1}</span><button disabled={cargando || !!error || filas.length <= 20} onClick={() => setPagina(p => p + 1)}>Siguiente</button></div>
  </div></section>;
}
