import { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { cargarComprasCliente, resumenGastoCliente } from '../utils/comprasClienteTamara';

const dinero = valor => `$${Number(valor).toLocaleString('es-UY', { maximumFractionDigits: 2 })}`;

export default function TotalGastadoClienteTamara({ clienteId, servicios }) {
  const [estado, setEstado] = useState({ cargando: true, total: null, error: '' });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const consulta = cargarComprasCliente(supabase, clienteId, setEstado);
    return consulta.cancelar;
  }, [clienteId, revision]);
  const resumen = !estado.cargando && !estado.error ? resumenGastoCliente(servicios, estado.total) : null;
  return <section aria-label="Total gastado de la clienta" style={{ background: '#fff7fb', borderRadius: 12, padding: '11px 13px' }}>
    <div style={{ fontSize: 10, fontWeight: 800, color: '#cc2674', textTransform: 'uppercase', marginBottom: 4 }}>Total gastado</div>
    {estado.cargando ? <div role="status">Cargando total…</div> : estado.error ? <div role="alert" style={{ fontSize: 12, color: '#a32d3c' }}>
      No se pudo obtener el total de productos. {estado.error}
      <div>Servicios: {dinero(servicios)} · Productos: no disponible</div>
      <button type="button" onClick={() => setRevision(r => r + 1)} style={{ marginTop: 6, padding: 6, cursor: 'pointer' }}>Reintentar total</button>
    </div> : <>
      <div style={{ fontSize: 15, fontWeight: 700, color: '#2d1f27' }}>{dinero(resumen.total)}</div>
      <div style={{ fontSize: 12, color: '#777', marginTop: 5 }}>Servicios {dinero(resumen.servicios)} · Productos {dinero(resumen.productos)}</div>
    </>}
  </section>;
}
