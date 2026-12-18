export const dineroProducto = valor => `$${Number(valor).toLocaleString('es-UY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const fechaVenta = valor => new Date(valor).toLocaleString('es-UY', { timeZone: 'America/Montevideo', dateStyle: 'short', timeStyle: 'short' });
export function importesVenta(venta) {
  const total = Number(venta.precio_unitario) * Number(venta.cantidad);
  const costo = Number(venta.costo_unitario) * Number(venta.cantidad);
  return { total, costo, ganancia: total - costo };
}
export function rentabilidadProducto(producto) {
  const precio = Number(producto.precio_actual), costo = Number(producto.costo_actual);
  return { ganancia: precio - costo, margen: precio === 0 ? null : (precio - costo) / precio * 100 };
}
export function importeFormulario(valor) {
  const texto = String(valor).trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(texto) || !Number.isFinite(Number(texto))) throw new Error('Ingresá un importe no negativo con hasta dos decimales.');
  return Number(texto);
}
export function mesUruguay(fecha = new Date()) {
  const partes = new Intl.DateTimeFormat('en', { timeZone: 'America/Montevideo', year: 'numeric', month: '2-digit' }).formatToParts(fecha);
  return `${partes.find(p => p.type === 'year').value}-${partes.find(p => p.type === 'month').value}`;
}
export function limitesMes(mes) {
  const [anio, numero] = mes.split('-').map(Number);
  const siguiente = numero === 12 ? `${anio + 1}-01` : `${anio}-${String(numero + 1).padStart(2, '0')}`;
  return { desde: `${mes}-01T00:00:00-03:00`, hasta: `${siguiente}-01T00:00:00-03:00` };
}
export function resumenVentas(ventas, mes) {
  return ventas.reduce((r, venta) => {
    if (venta.anulada || (mes && mesUruguay(new Date(venta.fecha_venta)) !== mes)) return r;
    const v = importesVenta(venta);
    return { unidades: r.unidades + Number(venta.cantidad), total: r.total + v.total, costo: r.costo + v.costo, ganancia: r.ganancia + v.ganancia };
  }, { unidades: 0, total: 0, costo: 0, ganancia: 0 });
}
// Paginar evita que el límite de filas de la API trunque las métricas del mes.
export async function cargarMetricasProductos(db, mes) {
  const { desde, hasta } = limitesMes(mes);
  const filas = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await db.from('ventas_productos')
      .select('id,cantidad,precio_unitario,costo_unitario,fecha_venta,anulada')
      .eq('anulada', false).gte('fecha_venta', desde).lt('fecha_venta', hasta)
      .order('id').range(offset, offset + 499);
    if (error) throw error;
    filas.push(...data);
    if (data.length < 500) break;
  }
  return resumenVentas(filas, mes);
}
export const camposVenta = '*,productos(nombre),clientes(nombre)';
