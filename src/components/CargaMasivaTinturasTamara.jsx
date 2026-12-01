import { useRef, useState } from 'react';
import { supabase } from '../supabaseClient';
import { analizarCsvTinturas, csvModeloTinturas, ejecutarOperacion, validarFilasCargaMasiva, unidades } from '../utils/tinturasTamara';

export default function CargaMasivaTinturasTamara({ productos, actor, ocupado, onClose, onDone }) {
  const [filas, setFilas] = useState([]); const [error, setError] = useState(''); const [mensaje, setMensaje] = useState(''); const inputRef = useRef(null);
  function descargarModelo() {
    const blob = new Blob([`\uFEFF${csvModeloTinturas()}`], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a'); enlace.href = url; enlace.download = 'modelo_tinturas_tamara.csv'; enlace.click(); URL.revokeObjectURL(url);
  }
  function leerArchivo(event) {
    const archivo = event.target.files?.[0]; if (!archivo) return; setError(''); setMensaje('');
    const lector = new FileReader(); lector.onload = () => { try { setFilas(validarFilasCargaMasiva(analizarCsvTinturas(lector.result), productos)); } catch (e) { setFilas([]); setError(e.message); } };
    lector.onerror = () => setError('No se pudo leer el archivo.'); lector.readAsText(archivo, 'UTF-8'); event.target.value = '';
  }
  async function confirmar() {
    if (!filas.length || filas.some(f => f.estado === 'ERROR')) return;
    setError(''); setMensaje('');
    try {
      const resultado = await ejecutarOperacion(supabase, actor, 'carga-masiva', 'registrar_carga_masiva_tinturas_tamara', { p_filas: filas.map(({ tono, nombre, marca, linea, gramos_por_unidad, cantidad, stock_minimo }) => ({ tono, nombre, marca: marca || null, linea: linea || null, gramos_por_unidad, cantidad, stock_minimo })) });
      setMensaje(`Carga confirmada: ${resultado.filas} filas y ${unidades(resultado.unidades)} unidades.`); await onDone();
    } catch (e) { setError(e.message || 'No se pudo confirmar la carga.'); }
  }
  const nuevas = filas.filter(f => f.estado === 'NUEVA').length; const existentes = filas.filter(f => f.estado === 'EXISTENTE').length; const errores = filas.filter(f => f.estado === 'ERROR').length; const total = filas.reduce((s, f) => s + (Number(f.cantidad) || 0), 0);
  return <section className="tarjeta carga-masiva" aria-label="Carga masiva de tinturas">
    <div className="barra"><h3>Carga masiva</h3><button type="button" disabled={ocupado} onClick={onClose}>Cerrar</button></div>
    <p className="muted">CSV UTF-8 compatible con Excel. Una fila representa una tintura y su entrada inicial.</p>
    <div className="acciones"><button type="button" onClick={descargarModelo}>Descargar modelo</button><button type="button" className="primario" disabled={ocupado} onClick={() => inputRef.current?.click()}>Seleccionar CSV</button><input ref={inputRef} hidden type="file" accept=".csv,text/csv" onChange={leerArchivo} /></div>
    {error && <p role="alert" className="error">{error}</p>}{mensaje && <p role="status">{mensaje}</p>}
    {filas.length > 0 && <><div className="resumen-carga"><strong>{nuevas} nuevas</strong><strong>{existentes} existentes</strong><strong>{filas.length} movimientos</strong><strong>{unidades(total)} unidades</strong>{errores > 0 && <strong>{errores} con error</strong>}</div>
      <div className="tabla-scroll"><table><thead><tr><th>Fila</th><th>Tono</th><th>Nombre</th><th>Marca</th><th>Línea</th><th>Presentación</th><th>Cantidad</th><th>Mínimo</th><th>Estado</th></tr></thead><tbody>{filas.map(f => <tr key={f.fila}><td>{f.fila}</td><td>{f.tono}</td><td>{f.nombre}</td><td>{f.marca}</td><td>{f.linea}</td><td>{f.gramos_por_unidad ? `${f.gramos_por_unidad} g` : 'Sin informar'}</td><td>{f.cantidad ?? ''}</td><td>{f.stock_minimo ?? ''}</td><td><strong>{f.estado}</strong>{f.errores?.map(e => <small className="error-fila" key={e}>{e}</small>)}</td></tr>)}</tbody></table></div>
      <div className="acciones"><button type="button" className="primario" disabled={ocupado || errores > 0} onClick={confirmar}>Confirmar carga</button></div>
    </>}
  </section>;
}
