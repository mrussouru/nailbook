export function cantidadDecimal(valor, { cero = false } = {}) {
  const texto = String(valor ?? '').trim().replace(',', '.');
  if (!/^\d+(?:\.\d{1,3})?$/.test(texto)) throw new Error('Ingresá una cantidad con hasta 3 decimales.');
  const cantidad = Number(texto);
  if (!Number.isFinite(cantidad) || cantidad > 999999999.999 || (cero ? cantidad < 0 : cantidad <= 0)) {
    throw new Error(cero ? 'Ingresá un valor mayor o igual a cero.' : 'Ingresá una cantidad mayor que cero.');
  }
  return cantidad;
}
export function normalizarTono(tono) {
  return String(tono ?? '').trim().replace(/,/g, '.');
}
export function esServicioTintura(nombre) {
  return ['color', 'diseño'].includes(String(nombre ?? '').trim().toLocaleLowerCase('es'));
}
export function admiteTinturas(detalles) {
  return detalles.some(d => d.servicio_id && esServicioTintura(d.servicios_tamara?.nombre));
}
export const columnasCargaMasiva = ['tono', 'nombre', 'marca', 'linea', 'gramos_por_unidad', 'cantidad', 'stock_minimo'];
export function identidadTintura(fila) {
  const normalizar = valor => String(valor ?? '').trim().toLocaleLowerCase('es');
  return [normalizar(normalizarTono(fila.tono)), normalizar(fila.nombre), normalizar(fila.marca), normalizar(fila.linea), fila.gramos_por_unidad == null || fila.gramos_por_unidad === '' ? '' : Number(fila.gramos_por_unidad).toFixed(3)].join('|');
}
function camposCsv(linea) {
  const campos = []; let actual = ''; let comillas = false;
  for (let i = 0; i < linea.length; i += 1) {
    const caracter = linea[i];
    if (caracter === '"' && linea[i + 1] === '"' && comillas) { actual += '"'; i += 1; }
    else if (caracter === '"') comillas = !comillas;
    else if (caracter === ',' && !comillas) { campos.push(actual); actual = ''; }
    else actual += caracter;
  }
  if (comillas) throw new Error('Hay comillas sin cerrar en una fila del CSV.');
  campos.push(actual); return campos;
}
export function analizarCsvTinturas(texto) {
  const lineas = String(texto ?? '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(linea => linea.trim() !== '');
  if (!lineas.length) throw new Error('El archivo CSV está vacío.');
  const encabezados = camposCsv(lineas[0]).map(x => x.trim().toLocaleLowerCase('es'));
  if (encabezados.join('|') !== columnasCargaMasiva.join('|')) throw new Error(`El encabezado debe ser: ${columnasCargaMasiva.join(',')}`);
  return lineas.slice(1).map((linea, indice) => {
    const valores = camposCsv(linea); if (valores.length !== columnasCargaMasiva.length) return { fila: indice + 2, estado: 'ERROR', errores: ['La cantidad de columnas no coincide.'], identidad: '' };
    return { fila: indice + 2, estado: 'PENDIENTE', errores: [], identidad: '', ...Object.fromEntries(columnasCargaMasiva.map((columna, i) => [columna, columna === 'tono' ? normalizarTono(valores[i]) : valores[i].trim()])) };
  });
}
export function validarFilasCargaMasiva(filas, productos = []) {
  const vistos = new Set(); const identidadesExistentes = new Map(productos.map(producto => [identidadTintura(producto), producto]));
  return filas.map(fila => {
    const errores = [...(fila.errores || [])]; let gramos = null; let cantidad = null; let stockMinimo = null;
    if (!String(fila.tono ?? '').trim()) errores.push('Falta tono.');
    if (!String(fila.nombre ?? '').trim()) errores.push('Falta nombre.');
    try { if (String(fila.gramos_por_unidad ?? '').trim() !== '') gramos = cantidadDecimal(fila.gramos_por_unidad); } catch { errores.push('Gramos por unidad inválidos.'); }
    try { cantidad = cantidadDecimal(fila.cantidad); } catch { errores.push('Cantidad inválida: debe ser mayor que cero.'); }
    try { stockMinimo = cantidadDecimal(fila.stock_minimo, { cero: true }); } catch { errores.push('Stock mínimo inválido.'); }
    const normalizada = identidadTintura({ ...fila, tono: normalizarTono(fila.tono), gramos_por_unidad: gramos });
    if (vistos.has(normalizada)) errores.push('Fila duplicada dentro del archivo.'); else vistos.add(normalizada);
    const existente = identidadesExistentes.get(normalizada);
    return { ...fila, tono: normalizarTono(fila.tono), gramos_por_unidad: gramos, cantidad, stock_minimo: stockMinimo, identidad: normalizada, existente, estado: errores.length ? 'ERROR' : existente ? 'EXISTENTE' : 'NUEVA', errores };
  });
}
export function csvModeloTinturas() {
  return `${columnasCargaMasiva.join(',')}\n6.66,Rojo intenso,Fidelité,,60,2,1\n7,Rubio,Primont,,60,3.5,1\n8.1,Rubio ceniza,Fidelité,,60,1,1\n`;
}
export function prepararConsumos(filas) {
  const ids = new Set();
  return filas.map(fila => {
    if (!fila.tintura_id) throw new Error('Seleccioná una tintura en cada fila.');
    if (ids.has(fila.tintura_id)) throw new Error('Una tintura no puede repetirse.');
    ids.add(fila.tintura_id);
    return { tintura_id: fila.tintura_id, cantidad: cantidadDecimal(fila.cantidad) };
  }).sort((a, b) => a.tintura_id.localeCompare(b.tintura_id));
}
export function unidades(valor) {
  return Number(valor).toLocaleString('es-UY', { maximumFractionDigits: 3 });
}
export function etiquetaTintura(t) {
  return [t.tono, t.nombre, t.marca, t.linea, t.gramos_por_unidad != null ? `${unidades(t.gramos_por_unidad)} g/unidad` : 'Contenido sin informar'].filter(Boolean).join(' · ');
}
export function periodoMes() {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montevideo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const parte = tipo => hoy.find(p => p.type === tipo).value;
  const hasta = `${parte('year')}-${parte('month')}-${parte('day')}`;
  return { desde: `${hasta.slice(0, 7)}-01`, hasta };
}
const clave = (actor, scope) => `nailbook:tinturas:${actor}:${scope}`;
export function operacionPendiente(actor, scope, storage = globalThis.sessionStorage) {
  const valor = storage.getItem(clave(actor, scope));
  return valor ? JSON.parse(valor) : null;
}
// Un error de transporte conserva la solicitud, incluso al recargar la pestaña.
// No se guarda información de clientas, credenciales ni tokens.
export async function ejecutarOperacion(cliente, actor, scope, rpc, parametros, storage = globalThis.sessionStorage, uuid = () => crypto.randomUUID()) {
  if (!actor) throw new Error('No se pudo identificar al usuario. Volvé a ingresar.');
  const key = clave(actor, scope);
  let pendiente = operacionPendiente(actor, scope, storage);
  if (pendiente && (pendiente.rpc !== rpc || JSON.stringify(pendiente.parametros) !== JSON.stringify(parametros))) {
    throw new Error('Hay una operación pendiente de confirmar. Reintentá la solicitud guardada antes de crear otra.');
  }
  if (!pendiente) {
    pendiente = { id: uuid(), rpc, parametros };
    storage.setItem(key, JSON.stringify(pendiente));
  }
  const { data, error } = await cliente.rpc(rpc, { ...parametros, p_operacion_id: pendiente.id });
  if (error) {
    // Solo rechazos SQL conocidos confirman rollback. 08xxx/HTTP/timeout son ambiguos.
    if (['22023', '22P02', '23502', '23503', '23505', '23514', '42501', 'P0001', '40001', '40P01'].includes(error.code)) storage.removeItem(key);
    throw new Error(error.message || 'No se pudo confirmar la operación. Reintentá la solicitud guardada.');
  }
  if (!data?.operacion_id) throw new Error('Respuesta incompleta. Reintentá la solicitud guardada para verificar el resultado.');
  storage.removeItem(key);
  return data;
}
export function reintentarOperacion(cliente, actor, scope) {
  const pendiente = operacionPendiente(actor, scope);
  if (!pendiente) throw new Error('No hay una operación pendiente.');
  return ejecutarOperacion(cliente, actor, scope, pendiente.rpc, pendiente.parametros);
}
