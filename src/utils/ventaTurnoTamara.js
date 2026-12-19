const clave = (actor, turnoId) => `nailbook:venta-turno:${actor}:${turnoId}`;

export function prepararVentaTurno(turno, seleccion, uuid = () => crypto.randomUUID()) {
  if (!seleccion) return null;
  if (!turno.cliente_id) throw new Error('El turno no tiene una clienta vinculada. Completá sin producto y registrá la venta desde Productos.');
  if (!seleccion.producto_id) throw new Error('Seleccioná el producto vendido o quitá la venta.');
  const cantidad = Number(seleccion.cantidad);
  if (!/^\d+$/.test(String(seleccion.cantidad)) || !Number.isInteger(cantidad) || cantidad <= 0 || cantidad > 2147483647) {
    throw new Error('La cantidad de productos debe ser un entero positivo.');
  }
  return { id: uuid(), cliente_id: turno.cliente_id, producto_id: seleccion.producto_id,
    cantidad, turno_tamara_id: turno.id, turno_id: null, precio_unitario: 0, costo_unitario: 0 };
}
export function guardarVentaPendiente(actor, turnoId, venta, storage = globalThis.sessionStorage) {
  if (venta) storage.setItem(clave(actor, turnoId), JSON.stringify(venta));
  else storage.removeItem(clave(actor, turnoId));
}
export function leerVentaPendiente(actor, turnoId, storage = globalThis.sessionStorage) {
  const dato = storage.getItem(clave(actor, turnoId));
  return dato ? JSON.parse(dato) : null;
}
// Se llama solamente DESPUÉS de confirmar la RPC de culminación.
// Su resultado distingue una venta fallida de una culminación fallida.
export async function registrarVentaTurno(db, venta) {
  if (!venta) return { venta: null, error: null };
  try {
    let { data, error } = await db.from('ventas_productos').insert(venta).select('id,precio_unitario,costo_unitario,cantidad').single();
    // Reintentar la misma solicitud conserva el UUID; nunca actualiza una venta.
    if (error?.code === '23505') {
      const respuesta = await db.from('ventas_productos').select('id,precio_unitario,costo_unitario,cantidad')
        .eq('id', venta.id).eq('cliente_id', venta.cliente_id).eq('producto_id', venta.producto_id)
        .eq('turno_tamara_id', venta.turno_tamara_id).eq('cantidad', venta.cantidad).single();
      data = respuesta.data; error = respuesta.error;
    }
    if (error) throw error;
    if (!data?.id) throw new Error('Respuesta de venta incompleta.');
    return { venta: data, error: null };
  } catch (error) {
    return { venta: null, error: error.message || 'No se recibió confirmación del servidor.' };
  }
}
