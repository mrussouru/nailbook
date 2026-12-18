import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import SelectorCliente from './SelectorCliente';
import { cargarMetricasProductos, camposVenta, dineroProducto as dinero, fechaVenta, importeFormulario, importesVenta, mesUruguay, rentabilidadProducto } from '../utils/productos';
import './ProductosVentas.css';

function EditorProducto({ producto, onCerrar, onGuardar }) {
  const [form, setForm] = useState({ ...producto, descripcion: producto.descripcion || '' });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const bloqueo = useRef(false);
  async function guardar(e) {
    e.preventDefault(); if (bloqueo.current) return;
    bloqueo.current = true; setOcupado(true); setError('');
    try {
      if (!form.nombre.trim()) throw new Error('El nombre es obligatorio.');
      const { error } = await supabase.from('productos').update({ nombre: form.nombre.trim(), descripcion: form.descripcion.trim() || null, precio_actual: importeFormulario(form.precio_actual), costo_actual: importeFormulario(form.costo_actual), activo: form.activo }).eq('id', producto.id).select('id').single();
      if (error) throw error;
      onGuardar();
    } catch (e) { setError(e.message); }
    finally { bloqueo.current = false; setOcupado(false); }
  }
  return <form className="pv-card" onSubmit={guardar}><h3>Editar producto</h3>
    {error && <p role="alert" className="pv-error">{error}</p>}
    <fieldset disabled={ocupado}>
      <label>Nombre<input required value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} /></label>
      <label>Descripción<textarea value={form.descripcion} onChange={e => setForm({ ...form, descripcion: e.target.value })} /></label>
      <div className="pv-grid">{[['precio_actual', 'Precio actual'], ['costo_actual', 'Costo actual']].map(([campo, titulo]) => <label key={campo}>{titulo}<input required inputMode="decimal" value={form[campo]} onChange={e => setForm({ ...form, [campo]: e.target.value })} /></label>)}</div>
      <label><input type="checkbox" checked={form.activo} onChange={e => setForm({ ...form, activo: e.target.checked })} /> Activo</label>
      <div className="pv-row"><button type="button" onClick={onCerrar}>Cancelar</button><button className="pv-primary">{ocupado ? 'Guardando…' : 'Guardar producto'}</button></div>
    </fieldset>
  </form>;
}

function RegistrarVenta({ productos, onCerrar, onGuardar }) {
  const [cliente, setCliente] = useState({ cliente_id: null, cliente: '', telefono: '' });
  const [productoId, setProductoId] = useState(productos.find(p => p.activo)?.id || '');
  const [cantidad, setCantidad] = useState('1');
  const [tipo, setTipo] = useState('');
  const [turnoId, setTurnoId] = useState('');
  const [turnos, setTurnos] = useState([]);
  const [cargandoTurnos, setCargandoTurnos] = useState(false);
  const [errorTurnos, setErrorTurnos] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const bloqueo = useRef(false);
  const intento = useRef(null);
  useEffect(() => {
    let vigente = true;
    setTurnos([]); setTurnoId(''); setErrorTurnos(''); setCargandoTurnos(false);
    if (!cliente.cliente_id || !tipo) return;
    setCargandoTurnos(true);
    (async () => {
      try {
        const { data, error } = await supabase.from(tipo === 'general' ? 'turnos' : 'turnos_tamara')
          .select('id,fecha,hora,estado').eq('cliente_id', cliente.cliente_id).order('fecha', { ascending: false }).limit(100);
        if (error) throw error;
        if (vigente) setTurnos(data);
      } catch (e) { if (vigente) setErrorTurnos(`No se pudieron cargar los turnos: ${e.message}`); }
      finally { if (vigente) setCargandoTurnos(false); }
    })();
    return () => { vigente = false; };
  }, [cliente.cliente_id, tipo]);
  async function guardar(e) {
    e.preventDefault(); if (bloqueo.current) return;
    bloqueo.current = true; setOcupado(true); setError('');
    try {
      if (!cliente.cliente_id || !productos.some(p => p.id === productoId && p.activo)) throw new Error('Elegí una clienta y un producto activo.');
      if (!/^\d+$/.test(cantidad) || Number(cantidad) < 1 || Number(cantidad) > 2147483647) throw new Error('Ingresá una cantidad entera positiva.');
      if (tipo && !turnos.some(t => t.id === turnoId)) throw new Error('Elegí un turno o seleccioná Sin turno.');
      const datos = { cliente_id: cliente.cliente_id, producto_id: productoId, cantidad: Number(cantidad), turno_id: tipo === 'general' ? turnoId : null, turno_tamara_id: tipo === 'tamara' ? turnoId : null };
      // Conservar el UUID al reintentar la misma solicitud evita duplicar una venta
      // si el servidor guardó pero se perdió la respuesta. Nunca se usa upsert.
      const firma = JSON.stringify(datos);
      if (!intento.current || intento.current.firma !== firma) intento.current = { firma, id: crypto.randomUUID() };
      let { data, error } = await supabase.from('ventas_productos').insert({ ...datos, id: intento.current.id, precio_unitario: 0, costo_unitario: 0 }).select(camposVenta).single();
      if (error?.code === '23505') {
        const respuesta = await supabase.from('ventas_productos').select(camposVenta).eq('id', intento.current.id).single();
        data = respuesta.data; error = respuesta.error;
      }
      if (error) throw error;
      onGuardar(data);
    } catch (e) { setError(`No se pudo confirmar la venta: ${e.message}. Si hubo un problema de conexión, reintentá sin cambiar los datos.`); }
    finally { bloqueo.current = false; setOcupado(false); }
  }
  return <form className="pv-card" onSubmit={guardar}><h3>Registrar venta</h3>
    {error && <p role="alert" className="pv-error">{error}</p>}
    <fieldset disabled={ocupado}>
      <SelectorCliente value={cliente} onChange={c => { setCliente(c); setTurnoId(''); }} permitirNueva={false} />
      <label>Producto<select required value={productoId} onChange={e => setProductoId(e.target.value)}><option value="">Elegir producto</option>{productos.filter(p => p.activo).map(p => <option key={p.id} value={p.id}>{p.nombre} · {dinero(p.precio_actual)}</option>)}</select></label>
      <label>Cantidad<input required inputMode="numeric" value={cantidad} onChange={e => setCantidad(e.target.value)} /></label>
      <label>Asociación opcional<select value={tipo} onChange={e => { setTipo(e.target.value); setTurnoId(''); }}><option value="">Sin turno</option><option value="general">Turno general</option><option value="tamara">Turno Tamara</option></select></label>
      {tipo && <label>Turno (hasta 100 recientes de la clienta)<select required disabled={!cliente.cliente_id || cargandoTurnos} value={turnoId} onChange={e => setTurnoId(e.target.value)}><option value="">{cargandoTurnos ? 'Cargando…' : 'Elegir turno'}</option>{turnos.map(t => <option key={t.id} value={t.id}>{t.fecha} · {t.hora?.slice(0, 5)} · {t.estado}</option>)}</select></label>}
      {tipo && !cargandoTurnos && !turnos.length && <p className="pv-muted">Sin turnos disponibles. Podés registrar la venta sin turno.</p>}
      {errorTurnos && <p role="alert" className="pv-error">{errorTurnos}</p>}
      <p className="pv-muted">Se guardará el precio y costo vigentes al registrar la venta.</p>
      <div className="pv-row"><button type="button" onClick={onCerrar}>Cancelar</button><button className="pv-primary" disabled={cargandoTurnos}>{ocupado ? 'Guardando…' : 'Confirmar venta'}</button></div>
    </fieldset>
  </form>;
}

function AnularVenta({ venta, onCerrar, onGuardar }) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const bloqueo = useRef(false);
  async function anular(e) {
    e.preventDefault(); if (bloqueo.current) return;
    if (!motivo.trim()) { setError('El motivo es obligatorio.'); return; }
    bloqueo.current = true; setOcupado(true); setError('');
    try {
      const { error } = await supabase.rpc('anular_venta_producto', { p_venta_id: venta.id, p_motivo: motivo.trim() });
      if (error) throw error;
      onGuardar();
    } catch (e) { setError(`No se pudo confirmar la anulación: ${e.message}. Actualizá el listado para comprobar el estado antes de reintentar.`); }
    finally { bloqueo.current = false; setOcupado(false); }
  }
  return <form onSubmit={anular} className="pv-card"><h3>Anular venta de {venta.productos?.nombre}</h3><p>Clienta: {venta.clientes?.nombre} · {fechaVenta(venta.fecha_venta)} · {dinero(importesVenta(venta).total)}</p><p>La venta se conservará en el historial y no podrá reactivarse.</p>
    {error && <p role="alert" className="pv-error">{error}</p>}
    <fieldset disabled={ocupado}><label>Motivo obligatorio<textarea required value={motivo} onChange={e => setMotivo(e.target.value)} /></label><div className="pv-row"><button type="button" onClick={onCerrar}>Cancelar</button><button className="pv-primary">{ocupado ? 'Anulando…' : 'Confirmar anulación'}</button></div></fieldset>
  </form>;
}

export default function ProductosVentas() {
  const [productos, setProductos] = useState([]);
  const [ventas, setVentas] = useState([]);
  const [metricas, setMetricas] = useState(null);
  const [filtro, setFiltro] = useState('todas');
  const [pagina, setPagina] = useState(0);
  const [revision, setRevision] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [formulario, setFormulario] = useState(null);
  const mes = mesUruguay();
  useEffect(() => {
    let vigente = true;
    setCargando(true); setError('');
    (async () => {
      try {
        let consulta = supabase.from('ventas_productos').select(camposVenta).order('fecha_venta', { ascending: false }).order('id');
        if (filtro !== 'todas') consulta = consulta.eq('anulada', filtro === 'anuladas');
        const resultados = await Promise.allSettled([
          supabase.from('productos').select('*').order('nombre'),
          consulta.range(pagina * 20, pagina * 20 + 20),
          cargarMetricasProductos(supabase, mes)
        ]);
        const fallido = resultados.find(r => r.status === 'rejected' || r.value?.error);
        if (fallido) throw fallido.reason || fallido.value.error;
        if (vigente) { setProductos(resultados[0].value.data); setVentas(resultados[1].value.data); setMetricas(resultados[2].value); }
      } catch (e) { if (vigente) setError(`No se pudo cargar Productos/Ventas: ${e.message}`); }
      finally { if (vigente) setCargando(false); }
    })();
    return () => { vigente = false; };
  }, [revision, filtro, pagina, mes]);
  function refrescar(texto) { setFormulario(null); setMensaje(texto); setRevision(r => r + 1); }
  return <div className="productos-v1">
    <div className="pv-row"><h2>Productos / Ventas</h2><button disabled={cargando || !!formulario} onClick={() => refrescar('')}>Actualizar</button></div>
    {mensaje && <div role="status" className="pv-success">{mensaje}</div>}
    {error && <div role="alert" className="pv-error">{error} <button onClick={() => setRevision(r => r + 1)}>Reintentar</button></div>}
    {cargando && <p role="status">Cargando productos y ventas…</p>}
    {!cargando && !error && <>
      <section className="pv-card"><h3>Este mes · {mes} (Uruguay)</h3><div className="pv-grid">{[['Unidades vendidas', metricas.unidades], ['Facturación', dinero(metricas.total)], ['Costo', dinero(metricas.costo)], ['Ganancia bruta', dinero(metricas.ganancia)]].map(([titulo, valor]) => <div className="pv-metric" key={titulo}>{titulo}<strong>{valor}</strong></div>)}</div><p className="pv-muted">Solo ventas vigentes. Importes históricos de cada venta.</p></section>
      <div className="pv-row"><h3>Productos</h3><button className="pv-primary" disabled={!!formulario || !productos.some(p => p.activo)} onClick={() => { setMensaje(''); setFormulario({ tipo: 'venta' }); }}>Registrar venta</button></div>
      {!productos.length && <p>No hay productos registrados.</p>}
      {productos.map(p => { const r = rentabilidadProducto(p); return <article className="pv-card" key={p.id}><div className="pv-row"><h3>{p.nombre}</h3><span className="pv-state">{p.activo ? 'Activo' : 'Inactivo'}</span></div>{p.descripcion && <p>{p.descripcion}</p>}<div className="pv-grid"><span>Precio: <strong>{dinero(p.precio_actual)}</strong></span><span>Costo: <strong>{dinero(p.costo_actual)}</strong></span><span>Ganancia/unidad: <strong>{dinero(r.ganancia)}</strong></span><span>Margen bruto: <strong>{r.margen === null ? '—' : `${r.margen.toLocaleString('es-UY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`}</strong></span></div><p><button disabled={!!formulario} onClick={() => setFormulario({ tipo: 'producto', dato: p })}>Editar producto</button></p></article>; })}
      {formulario?.tipo === 'producto' && <EditorProducto producto={formulario.dato} onCerrar={() => setFormulario(null)} onGuardar={() => refrescar('Producto actualizado. Las ventas anteriores conservan sus importes.')} />}
      {formulario?.tipo === 'venta' && <RegistrarVenta productos={productos} onCerrar={() => setFormulario(null)} onGuardar={venta => { const v = importesVenta(venta); setPagina(0); setFiltro('todas'); refrescar(`Venta registrada. Precio unitario: ${dinero(venta.precio_unitario)} · Costo unitario: ${dinero(venta.costo_unitario)} · Total: ${dinero(v.total)} · Costo total: ${dinero(v.costo)} · Ganancia: ${dinero(v.ganancia)}.`); }} />}
      {formulario?.tipo === 'anular' && <AnularVenta venta={formulario.dato} onCerrar={() => setFormulario(null)} onGuardar={() => refrescar('Venta anulada. Se conserva en el historial.')} />}
      <div className="pv-row"><h3>Ventas recientes</h3><label>Estado<select disabled={!!formulario} value={filtro} onChange={e => { setFiltro(e.target.value); setPagina(0); }}><option value="todas">Todas</option><option value="vigentes">Vigentes</option><option value="anuladas">Anuladas</option></select></label></div>
      {!ventas.length && <p>No hay ventas para este filtro.</p>}
      {ventas.slice(0, 20).map(v => { const t = importesVenta(v); return <article className={`pv-card ${v.anulada ? 'pv-anulada' : ''}`} key={v.id}><div className="pv-row"><strong>{v.clientes?.nombre || 'Clienta'} · {v.productos?.nombre || 'Producto'}</strong><span className="pv-state">{v.anulada ? 'Anulada' : 'Vigente'}</span></div><p className="pv-muted">{fechaVenta(v.fecha_venta)} · {v.cantidad} unidad(es) · {v.turno_id ? 'Turno general' : v.turno_tamara_id ? 'Turno Tamara' : 'Sin turno'}</p><div className="pv-grid"><span>Total vendido: <strong>{dinero(t.total)}</strong></span><span>Costo total: <strong>{dinero(t.costo)}</strong></span><span>Ganancia bruta: <strong>{dinero(t.ganancia)}</strong></span></div>{v.anulada ? <p>Motivo: {v.motivo_anulacion} · {fechaVenta(v.anulada_at)}</p> : <p><button disabled={!!formulario} onClick={() => setFormulario({ tipo: 'anular', dato: v })}>Anular</button></p>}</article>; })}
      <div className="pv-row"><button disabled={!!formulario || pagina === 0} onClick={() => setPagina(p => p - 1)}>Anterior</button><span>Página {pagina + 1}</span><button disabled={!!formulario || ventas.length <= 20} onClick={() => setPagina(p => p + 1)}>Siguiente</button></div>
    </>}
  </div>;
}
