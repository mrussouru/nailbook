import test from 'node:test';
import assert from 'node:assert/strict';
import { importesVenta, rentabilidadProducto, resumenVentas, mesUruguay, limitesMes, importeFormulario, cargarMetricasProductos } from '../src/utils/productos.js';

test('kit: ganancia 345,50 y margen 46,07%; precio cero y pérdida', () => {
  const r = rentabilidadProducto({ precio_actual: 750, costo_actual: 404.50 });
  assert.equal(r.ganancia, 345.50);
  assert.equal(r.margen.toFixed(2), '46.07');
  assert.equal(rentabilidadProducto({ precio_actual: 0, costo_actual: 10 }).margen, null);
  assert.equal(rentabilidadProducto({ precio_actual: 50, costo_actual: 100 }).ganancia, -50);
});
test('venta usa snapshots, cantidades y nunca precios actuales', () => {
  assert.deepEqual(importesVenta({ cantidad: 2, precio_unitario: '750', costo_unitario: '404.50', precio_actual: 9999, costo_actual: 0 }), { total: 1500, costo: 809, ganancia: 691 });
});
test('mes Uruguay y límites exclusivos, incluyendo cambio de año', () => {
  assert.equal(mesUruguay(new Date('2027-01-01T02:59:59Z')), '2026-12');
  assert.equal(mesUruguay(new Date('2027-01-01T03:00:00Z')), '2027-01');
  assert.deepEqual(limitesMes('2026-12'), { desde: '2026-12-01T00:00:00-03:00', hasta: '2027-01-01T00:00:00-03:00' });
});
test('resumen excluye anuladas y ventas fuera de mes, suma unidades', () => {
  const base = { cantidad: 2, precio_unitario: '750', costo_unitario: '404.5', anulada: false };
  assert.deepEqual(resumenVentas([
    { ...base, fecha_venta: '2026-12-01T03:00:00Z' },
    { ...base, fecha_venta: '2027-01-01T02:59:59Z' },
    { ...base, fecha_venta: '2026-12-01T02:59:59Z' },
    { ...base, fecha_venta: '2027-01-01T03:00:00Z' },
    { ...base, fecha_venta: '2026-12-10T12:00:00Z', anulada: true }
  ], '2026-12'), { unidades: 4, total: 3000, costo: 1618, ganancia: 1382 });
  assert.deepEqual(resumenVentas([], '2026-12'), { unidades: 0, total: 0, costo: 0, ganancia: 0 });
});
test('importes aceptan coma, punto y cero; rechazan vacíos, negativos y texto', () => {
  assert.equal(importeFormulario('404,50'), 404.5);
  assert.equal(importeFormulario('750.25'), 750.25);
  assert.equal(importeFormulario('0'), 0);
  for (const x of ['', ' ', '-1', 'Infinity', 'NaN', '1.234', '1,2.3']) assert.throws(() => importeFormulario(x));
});
test('métricas recorren más de mil filas y propagan errores de API', async () => {
  const filas = Array.from({ length: 1001 }, (_, i) => ({ id: String(i), cantidad: 1, precio_unitario: 10, costo_unitario: 4, fecha_venta: '2026-12-10T12:00:00Z', anulada: false }));
  const rangos = [];
  const db = { from() { return { select() { return this; }, eq() { return this; }, gte() { return this; }, lt() { return this; }, order() { return this; }, range(a, b) { rangos.push([a,b]); return Promise.resolve({ data: filas.slice(a,b+1), error: null }); } }; } };
  assert.deepEqual(await cargarMetricasProductos(db, '2026-12'), { unidades: 1001, total: 10010, costo: 4004, ganancia: 6006 });
  assert.equal(rangos.length, 3);
  const error = new Error('RLS/API');
  const roto = { from() { const q = db.from(); q.range = async () => ({ error }); return q; } };
  await assert.rejects(cargarMetricasProductos(roto, '2026-12'), /RLS\/API/);
});
