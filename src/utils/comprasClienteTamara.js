// Solo presentación de la ficha: no modifica los valores de clientes_tamara_resumen.
export function resumenGastoCliente(servicios, productos) {
  const totalServicios = Number(servicios ?? 0);
  const totalProductos = Number(productos);
  if (!Number.isFinite(totalServicios) || !Number.isFinite(totalProductos)) throw new Error('Importes inválidos.');
  return { servicios: totalServicios, productos: totalProductos, total: totalServicios + totalProductos };
}

export function cargarComprasCliente(db, clienteId, publicar) {
  let vigente = true;
  publicar({ cargando: true, total: null, error: '' });
  const terminado = (async () => {
    try {
      let offset = 0, total = 0;
      while (vigente) {
        const { data, error } = await db.from('ventas_productos')
          .select('id,cantidad,precio_unitario,anulada')
          .eq('cliente_id', clienteId).eq('anulada', false)
          .order('id').range(offset, offset + 499);
        if (!vigente) return;
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error('Respuesta de compras incompleta.');
        if (!data.length) break;
        for (const venta of data) {
          if (venta.anulada) continue;
          const importe = Number(venta.cantidad) * Number(venta.precio_unitario);
          if (!Number.isFinite(importe)) throw new Error('Importe de compra inválido.');
          total += importe;
        }
        // Avanzar por las filas recibidas, incluso si el servidor tiene un
        // límite menor que 500. Una página vacía confirma el final.
        offset += data.length;
      }
      if (vigente) publicar({ cargando: false, total, error: '' });
    } catch (e) {
      if (vigente) publicar({ cargando: false, total: null, error: e.message || 'No se pudieron consultar las compras.' });
    }
  })();
  return { terminado, cancelar: () => { vigente = false; } };
}
