import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import { useUsuario } from '../context/UsuarioContext';
import { cantidadDecimal, etiquetaTintura, ejecutarOperacion, normalizarTono, operacionPendiente, periodoMes, reintentarOperacion, unidades } from '../utils/tinturasTamara';
import CargaMasivaTinturasTamara from './CargaMasivaTinturasTamara';
import './TinturasTamara.css';

const vacio = () => ({ id: crypto.randomUUID(), tono: '', nombre: '', marca: '', linea: '', gramos_por_unidad: '', stock_minimo: '0', activa: true });
export default function TinturasTamara() {
  const { usuario } = useUsuario();
  const actor = usuario?.auth_id;
  const [productos, setProductos] = useState([]);
  const [resumen, setResumen] = useState(null);
  const [busqueda, setBusqueda] = useState('');
  const [marca, setMarca] = useState('');
  const [filtro, setFiltro] = useState('activas');
  const [periodo, setPeriodo] = useState(periodoMes);
  const [form, setForm] = useState(null);
  const [accion, setAccion] = useState(null);
  const [cantidad, setCantidad] = useState('');
  const [observacion, setObservacion] = useState('');
  const [motivo, setMotivo] = useState('');
  const [historial, setHistorial] = useState(null);
  const [historiaProducto, setHistoriaProducto] = useState('');
  const [pagina, setPagina] = useState(0);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [cargando, setCargando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [cargaMasiva, setCargaMasiva] = useState(false);
  const [pendiente, setPendiente] = useState(() => operacionPendiente(actor, 'stock'));
  const bloqueo = useRef(false);
  const formularioRef = useRef(null);
  const peticion = useRef(0);

  useEffect(() => { cargar(); return () => { peticion.current++; }; }, []);
  useEffect(() => { if (form || accion) formularioRef.current?.scrollIntoView({ block: 'start' }); }, [Boolean(form), Boolean(accion)]);

  function parametrosPeriodo() {
    if (!periodo.desde || !periodo.hasta || periodo.desde > periodo.hasta) throw new Error('Revisá el período: desde no puede superar hasta.');
    return { p_desde: periodo.desde, p_hasta: periodo.hasta };
  }
  async function cargar() {
    const id = ++peticion.current;
    setCargando(true); setError(''); setHistorial(null); setResumen(null);
    try {
      const params = parametrosPeriodo();
      const resultados = await Promise.all([supabase.rpc('listar_tinturas_tamara'), supabase.rpc('resumen_tinturas_tamara', params)]);
      if (id !== peticion.current) return;
      if (!resultados[0].error) setProductos(resultados[0].data || []);
      if (!resultados[1].error) setResumen(resultados[1].data);
      const fallo = resultados.find(r => r.error);
      if (fallo) throw fallo.error;
    } catch (e) { if (id === peticion.current) setError(e.message || 'No se pudieron cargar las tinturas.'); }
    finally { if (id === peticion.current) setCargando(false); }
  }
  async function mutar(trabajo) {
    if (bloqueo.current) return;
    bloqueo.current = true; setOcupado(true); setError(''); setMensaje('');
    try { await trabajo(); }
    catch (e) { setError(e.message || 'No se pudo confirmar la operación.'); }
    finally { bloqueo.current = false; setOcupado(false); setPendiente(operacionPendiente(actor, 'stock')); }
  }
  async function guardarProducto(e) {
    e.preventDefault();
    await mutar(async () => {
      const tono = normalizarTono(form.tono);
      if (!tono || !form.nombre.trim()) throw new Error('Completá tono y nombre.');
      setForm(actual => ({ ...actual, tono }));
      const { error } = await supabase.rpc('guardar_tintura_tamara', {
        p_id: form.id, p_tono: tono, p_nombre: form.nombre.trim(), p_marca: form.marca || null,
        p_linea: form.linea || null, p_gramos_por_unidad: form.gramos_por_unidad === '' || form.gramos_por_unidad == null ? null : cantidadDecimal(form.gramos_por_unidad),
        p_stock_minimo: cantidadDecimal(form.stock_minimo, { cero: true }), p_activa: form.activa
      });
      if (error) throw new Error(error.code === '23505' ? 'Ya existe esa tintura con la misma presentación. Buscá también entre las inactivas.' : error.message);
      setForm(null); setMensaje('Tintura guardada.'); await cargar();
    });
  }
  function iniciar(tipo, producto) {
    setForm(null); setAccion({ tipo, producto }); setCantidad(''); setObservacion(''); setMotivo(''); setError(''); setMensaje('');
  }
  async function guardarStock(e) {
    e.preventDefault();
    await mutar(async () => {
      const inventario = accion.tipo === 'inventario';
      const valor = cantidadDecimal(cantidad, { cero: inventario });
      const params = inventario
        ? { p_tintura_id: accion.producto.id, p_stock_contado: valor, p_stock_esperado: Number(accion.producto.stock_actual), p_observacion: observacion.trim() || null, p_motivo: motivo || null }
        : { p_tintura_id: accion.producto.id, p_cantidad: valor, p_observacion: observacion.trim() || null };
      const resultado = await ejecutarOperacion(supabase, actor, 'stock', inventario ? 'registrar_inventario_tintura_tamara' : 'registrar_entrada_tintura_tamara', params);
      setAccion(null); setMensaje(`Operación registrada. Stock: ${unidades(resultado.stock_actual)} u.`); await cargar();
    });
  }
  async function recuperar() {
    await mutar(async () => {
      const resultado = await reintentarOperacion(supabase, actor, 'stock');
      setAccion(null); setMensaje(`Operación confirmada. Stock al registrarla: ${unidades(resultado.stock_actual)} u.`); await cargar();
    });
  }
  async function verHistorial(productoId = historiaProducto, nuevaPagina = 0) {
    await mutar(async () => {
      const { data, error } = await supabase.rpc('historial_tinturas_tamara', { ...parametrosPeriodo(), p_tintura_id: productoId || null, p_limite: 50, p_offset: nuevaPagina * 50 });
      if (error) throw error;
      setHistorial(data || []); setHistoriaProducto(productoId); setPagina(nuevaPagina);
    });
  }
  const visibles = productos.filter(p => {
    const texto = `${p.tono} ${p.nombre}`.toLocaleLowerCase('es');
    return texto.includes(busqueda.trim().toLocaleLowerCase('es')) && (!marca || p.marca === marca)
      && (filtro === 'todas' || (filtro === 'activas' && p.activa) || (filtro === 'inactivas' && !p.activa)
        || (filtro === 'bajo' && p.activa && Number(p.stock_actual) < Number(p.stock_minimo))
        || (filtro === 'negativo' && Number(p.stock_actual) < 0));
  });
  if (usuario?.rol !== 'dueno') return null;
  return <div className="tinturas">
    <div className="barra"><h2>Tinturas</h2><div className="acciones"><button className="primario" disabled={ocupado} onClick={() => { setCargaMasiva(false); setAccion(null); setForm(vacio()); }}>Nueva tintura</button><button disabled={ocupado} onClick={() => { setForm(null); setAccion(null); setCargaMasiva(true); }}>Carga masiva</button></div></div>
    {error && <p role="alert" className="error">{error}</p>}
    {mensaje && <p role="status">{mensaje}</p>}
    {pendiente && <div className="aviso" role="status">Hay una {pendiente.rpc.includes('inventario') ? 'operación de inventario' : 'entrada'} pendiente de confirmar. Se reenviará la misma solicitud, sin duplicar stock. <button disabled={ocupado} onClick={recuperar}>Reintentar operación guardada</button></div>}
    {cargaMasiva && <CargaMasivaTinturasTamara productos={productos} actor={actor} ocupado={ocupado} onClose={() => setCargaMasiva(false)} onDone={async () => { setCargaMasiva(false); setMensaje('Carga masiva confirmada.'); await cargar(); }} />}
    <div ref={formularioRef}>
      {form && <form className="tarjeta" onSubmit={guardarProducto}>
        <h3>{productos.some(p => p.id === form.id) ? 'Editar tintura' : 'Nueva tintura'}</h3>
        <div className="campos">{[['tono','Tono'],['nombre','Nombre'],['marca','Marca (opcional)'],['linea','Línea (opcional)'],['gramos_por_unidad','Gramos por unidad (opcional)'],['stock_minimo','Stock mínimo (unidades)']].map(([key,label]) => <label key={key}>{label}<input required={['tono','nombre','stock_minimo'].includes(key)} inputMode={['gramos_por_unidad','stock_minimo'].includes(key) ? 'decimal' : 'text'} disabled={ocupado} value={form[key] ?? ''} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} /></label>)}</div>
        <label className="check"><input type="checkbox" checked={form.activa} disabled={ocupado} onChange={e => setForm(f => ({ ...f, activa: e.target.checked }))} />Activa</label>
        <p className="muted">El stock se registra mediante Entrada o Inventario. Desactivar conserva el historial.</p>
        <div className="acciones"><button className="primario" disabled={ocupado}>Guardar tintura</button><button type="button" disabled={ocupado} onClick={() => setForm(null)}>Cancelar</button></div>
      </form>}
      {accion && <form className="tarjeta" onSubmit={guardarStock}>
        <h3>{accion.tipo === 'entrada' ? 'Entrada de stock' : 'Inventario físico'}</h3>
        <p>{etiquetaTintura(accion.producto)}</p><p>Stock visto: {unidades(accion.producto.stock_actual)} u.</p>
        <label>{accion.tipo === 'entrada' ? 'Unidades que ingresan' : 'Unidades contadas'}<input required inputMode="decimal" value={cantidad} disabled={ocupado || Boolean(pendiente)} onChange={e => setCantidad(e.target.value)} /></label>
        {accion.tipo === 'inventario' && <label>Motivo (opcional)<select value={motivo} disabled={ocupado || Boolean(pendiente)} onChange={e => setMotivo(e.target.value)}><option value="">Sin motivo</option>{[['diferencia','Diferencia de inventario'],['vencimiento','Vencimiento'],['derrame','Derrame'],['descarte','Descarte'],['otro','Otro']].map(([v,l]) => <option key={v} value={v}>{l}</option>)}</select></label>}
        <label>Observación (opcional)<textarea value={observacion} disabled={ocupado || Boolean(pendiente)} onChange={e => setObservacion(e.target.value)} /></label>
        <div className="acciones"><button className="primario" disabled={ocupado || Boolean(pendiente)}>Registrar</button><button type="button" disabled={ocupado} onClick={() => setAccion(null)}>Cerrar</button></div>
        {accion.tipo === 'inventario' && <p className="muted">Si el stock cambió, cerrá este formulario, actualizá y revisá el conteo antes de abrir otro inventario.</p>}
      </form>}
    </div>
    <section className="tarjeta" aria-label="Estadísticas de tinturas">
      <h3>Consumo del período</h3>
      <div className="campos"><label>Desde<input type="date" value={periodo.desde} onChange={e => setPeriodo(p => ({ ...p, desde: e.target.value }))} /></label><label>Hasta<input type="date" value={periodo.hasta} onChange={e => setPeriodo(p => ({ ...p, hasta: e.target.value }))} /></label></div>
      <button disabled={cargando || ocupado} onClick={cargar}>Actualizar período y stock</button>
      {cargando && <p role="status">Cargando…</p>}
      {resumen && <><div className="metricas"><p><strong>{unidades(resumen.unidades_consumidas)} u.</strong><br />consumidas</p><p><strong>{resumen.bajo_minimo}</strong><br />activas bajo mínimo</p><p><strong>{resumen.stock_negativo}</strong><br />activas con stock negativo</p></div>
        <h4>Tinturas utilizadas, de mayor a menor consumo</h4>
        {resumen.consumos?.length ? resumen.consumos.map(t => <p key={t.tintura_id}>{etiquetaTintura(t)} — <strong>{unidades(t.unidades)} u.</strong></p>) : <p>Sin consumos registrados en este período.</p>}
      </>}
    </section>
    <div className="campos">
      <label>Buscar tono o nombre<input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} /></label>
      <label>Marca<select value={marca} onChange={e => setMarca(e.target.value)}><option value="">Todas</option>{[...new Set(productos.map(p => p.marca).filter(Boolean))].sort().map(m => <option key={m}>{m}</option>)}</select></label>
      <label>Mostrar<select value={filtro} onChange={e => setFiltro(e.target.value)}>{[['activas','Activas'],['inactivas','Inactivas'],['todas','Todas'],['bajo','Bajo mínimo'],['negativo','Stock negativo']].map(([v,l]) => <option key={v} value={v}>{l}</option>)}</select></label>
    </div>
    <div className="lista">{visibles.map(p => <article className="tarjeta" key={p.id}>
      <h3>{p.tono} · {p.nombre}</h3><p className="muted">{[p.marca,p.linea].filter(Boolean).join(' · ') || 'Sin marca/línea'} · {p.gramos_por_unidad != null ? `${unidades(p.gramos_por_unidad)} g/unidad` : 'Contenido sin informar'}</p>
      <p><strong>{unidades(p.stock_actual)} unidades</strong> · Mínimo: {unidades(p.stock_minimo)}</p>
      {!p.activa && <p>Inactiva</p>}
      {Number(p.stock_actual) < 0 ? <p className="aviso">Stock negativo: revisá el inventario.</p> : Number(p.stock_actual) < Number(p.stock_minimo) && <p className="aviso">Stock bajo mínimo</p>}
      <div className="acciones"><button disabled={ocupado || Boolean(pendiente) || !p.activa} onClick={() => iniciar('entrada',p)}>Entrada</button><button disabled={ocupado || Boolean(pendiente)} onClick={() => iniciar('inventario',p)}>Inventario</button><button disabled={ocupado} onClick={() => verHistorial(p.id)}>Historial</button><button disabled={ocupado} onClick={() => { setAccion(null); setForm({ ...p }); }}>Editar / {p.activa ? 'desactivar' : 'activar'}</button></div>
    </article>)}</div>
    {!cargando && !visibles.length && <p>No hay tinturas para estos filtros.</p>}
    <section className="tarjeta" aria-label="Historial de tinturas"><h3>Historial de movimientos</h3>
      <label>Tintura<select value={historiaProducto} onChange={e => { setHistoriaProducto(e.target.value); setHistorial(null); }}><option value="">Todas</option>{productos.map(p => <option key={p.id} value={p.id}>{etiquetaTintura(p)}</option>)}</select></label>
      <p className="muted">Usa el período Desde/Hasta indicado arriba. El consumo corresponde a la fecha de la atención.</p>
      <button disabled={ocupado} onClick={() => verHistorial()}>Consultar historial</button>
      {historial && <>{historial.length === 0 && <p>Sin operaciones en este período.</p>}{historial.map(h => <div className="tarjeta" key={`${h.operacion_id}-${h.movimiento_id || 'sin-movimiento'}`}>
        <strong>{h.fecha_operacion} · {h.tipo || h.operacion_tipo} · {unidades(h.cantidad)} u.</strong>
        {h.tintura_id && <p>{etiquetaTintura(h)}</p>}
        {h.operacion_tipo === 'inventario' && <p>Stock anterior: {unidades(h.stock_anterior)} · Contado: {unidades(h.stock_contado)}{!h.movimiento_id && ' · Sin diferencia'}</p>}
        {h.turno_id && <p>Atención de {h.clienta || 'clienta'} · <span className="muted">Turno: {h.turno_id}</span></p>}
        {(h.motivo || h.observacion) && <p>{[h.motivo,h.observacion].filter(Boolean).join(' · ')}</p>}
        <small>Registrado: {new Date(h.created_at).toLocaleString('es-UY', { timeZone: 'America/Montevideo' })}</small>
      </div>)}<div className="acciones"><button disabled={ocupado || pagina === 0} onClick={() => verHistorial(historiaProducto,pagina - 1)}>Anterior</button><button disabled={ocupado || historial.length < 50} onClick={() => verHistorial(historiaProducto,pagina + 1)}>Siguiente</button></div></>}
    </section>
  </div>;
}
