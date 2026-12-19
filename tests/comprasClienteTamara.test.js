import test from 'node:test';
import assert from 'node:assert/strict';
import { cargarComprasCliente, resumenGastoCliente } from '../src/utils/comprasClienteTamara.js';
function base(filas, limite = 500, fallo = null) {
  const rangos = [];
  return { rangos, from(tabla) {
    assert.equal(tabla, 'ventas_productos');
    const filtros = [];
    const q = { select() { return q; }, eq(k,v) { filtros.push([k,v]); return q; }, order(k) { assert.equal(k,'id'); return q; }, async range(a,b) {
      rangos.push([a,b]);
      return { data: filas.filter(f => filtros.every(([k,v]) => f[k] === v)).slice(a,Math.min(b+1,a+limite)), error: fallo };
    } }; return q;
  } };
}
const venta = (extra = {}) => ({ id:'1', cliente_id:'a', cantidad:1, precio_unitario:'750', anulada:false, ...extra });
async function consultar(db, id = 'a') {
  const estados=[]; const c=cargarComprasCliente(db,id,e=>estados.push(e)); await c.terminado; return estados;
}
test('11.500 + 750 = 12.250 sin alterar resumen original ni ticket 5.750', async () => {
  const original=Object.freeze({total_gastado:11500,ticket_promedio:5750});
  const estados=await consultar(base([venta()]));
  assert.deepEqual(resumenGastoCliente(original.total_gastado,estados.at(-1).total),{servicios:11500,productos:750,total:12250});
  assert.equal(original.ticket_promedio,5750);assert.equal(original.total_gastado,11500);
  assert.deepEqual(estados[0],{cargando:true,total:null,error:''});
});
test('excluye anuladas y otras clientas; cantidades, snapshots y todos los vínculos', async () => {
  const filas=[venta({cantidad:2,precio_actual:9999}),venta({id:'2',turno_tamara_id:'t'}),venta({id:'3',turno_id:'g'}),venta({id:'4',anulada:true}),venta({id:'5',cliente_id:'b'})];
  assert.equal((await consultar(base(filas))).at(-1).total,3000);
});
test('más de 1000 ventas y límite servidor menor que página solicitada', async () => {
  const db=base(Array.from({length:1203},(_,i)=>venta({id:String(i),precio_unitario:1})),73);
  assert.equal((await consultar(db)).at(-1).total,1203);
  assert(db.rangos.length>16);assert.equal(db.rangos[1][0],73);
});
test('sin compras devuelve cero; conserva centavos', async () => {
  assert.equal((await consultar(base([]))).at(-1).total,0);
  assert.equal((await consultar(base([venta({precio_unitario:'404.50',cantidad:2})]))).at(-1).total,809);
});
test('error inicial o en página posterior no publica un cero ni total parcial', async () => {
  const estados=await consultar(base([],500,{message:'Sin permisos'}));
  assert.deepEqual(estados.at(-1),{cargando:false,total:null,error:'Sin permisos'});
  const db=base([venta()]);const original=db.from;let paginas=0;
  db.from=tabla=>{const q=original(tabla), range=q.range;q.range=(...args)=>++paginas===2?Promise.reject(Error('Red')):range(...args);return q;};
  assert.deepEqual((await consultar(db)).at(-1),{cargando:false,total:null,error:'Red'});
});
test('cambio rápido: respuesta tardía de A no sobrescribe B, tampoco su error', async () => {
  for (const falla of [false,true]) {
    let resolver;
    const lento=base([]);const from=lento.from;
    lento.from=t=>{const q=from(t);q.range=()=>new Promise(r=>{resolver=r;});return q;};
    const publicados=[];
    const a=cargarComprasCliente(lento,'a',e=>publicados.push(e));a.cancelar();
    await cargarComprasCliente(base([venta({cliente_id:'b',precio_unitario:250})]),'b',e=>publicados.push(e)).terminado;
    const cantidad=publicados.length;
    resolver(falla?{error:{message:'Error tardío'}}:{data:[venta()],error:null});await a.terminado;
    assert.equal(publicados.length,cantidad);assert.equal(publicados.at(-1).total,250);
  }
});
