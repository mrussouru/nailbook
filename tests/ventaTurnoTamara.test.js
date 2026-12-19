import test from 'node:test';
import assert from 'node:assert/strict';
import { prepararVentaTurno, registrarVentaTurno, guardarVentaPendiente, leerVentaPendiente } from '../src/utils/ventaTurnoTamara.js';
const turno = { id: 'turno-tamy', cliente_id: 'clienta' };
test('sin producto no crea venta ni accede a la API', async () => {
  const venta = prepararVentaTurno(turno, null);
  assert.equal(venta, null);
  assert.deepEqual(await registrarVentaTurno({ from() { throw Error('No debe consultar'); } }, venta), { venta: null, error: null });
});
test('payload vincula clienta y turno Tamara, usa cantidad y placeholders, ignora precios de UI', () => {
  assert.deepEqual(prepararVentaTurno(turno, { producto_id: 'kit', cantidad: '2', precio_unitario: 999, costo_unitario: 888, precio_actual: 777 }, () => 'venta'), {
    id: 'venta', cliente_id: 'clienta', producto_id: 'kit', cantidad: 2,
    turno_tamara_id: 'turno-tamy', turno_id: null, precio_unitario: 0, costo_unitario: 0
  });
  for (const cantidad of ['0','-1','1.5','','Infinity','2147483648']) assert.throws(() => prepararVentaTurno(turno, { producto_id: 'kit', cantidad }));
  assert.throws(() => prepararVentaTurno({}, { producto_id: 'kit', cantidad: '1' }));
  assert.throws(() => prepararVentaTurno(turno, { producto_id: '', cantidad: '1' }));
});
test('error SQL o transporte de venta se devuelve separado, sin lanzar fallo de culminación', async () => {
  for (const transporte of [false, true]) {
    const db = { from() { return { insert() { return this; }, select() { return this; }, async single() {
      if (transporte) throw Error('Sin conexión');
      return { error: { message: 'Producto inactivo' } };
    } }; } };
    const r = await registrarVentaTurno(db, { id: 'v' });
    assert.equal(r.venta, null); assert(r.error);
  }
});
test('selección y UUID se conservan para reintento y se aíslan por dueño/turno', () => {
  const mapa = new Map();
  const storage = { getItem: k => mapa.get(k), setItem: (k,v) => mapa.set(k,v), removeItem: k => mapa.delete(k) };
  const venta = prepararVentaTurno(turno, { producto_id: 'kit', cantidad: '2' }, () => 'uuid-estable');
  guardarVentaPendiente('dueno', turno.id, venta, storage);
  assert.deepEqual(leerVentaPendiente('dueno', turno.id, storage), venta);
  assert.equal(leerVentaPendiente('otro', turno.id, storage), null);
  guardarVentaPendiente('dueno', turno.id, null, storage);
  assert.equal(leerVentaPendiente('dueno', turno.id, storage), null);
});
