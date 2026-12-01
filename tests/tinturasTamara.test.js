import test from 'node:test';
import assert from 'node:assert/strict';
import { cantidadDecimal, admiteTinturas, prepararConsumos, ejecutarOperacion, operacionPendiente, etiquetaTintura, analizarCsvTinturas, validarFilasCargaMasiva, csvModeloTinturas, normalizarTono } from '../src/utils/tinturasTamara.js';

function memoria() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key,v) => values.set(key,v), removeItem: key => values.delete(key) };
}
test('cantidades decimales exactas de UI: coma, punto, cuartos y tres decimales', () => {
  for (const [input, expected] of [['0,25',.25],['0.5',.5],['1',1],['1,25',1.25],[' 0.001 ',.001]]) assert.equal(cantidadDecimal(input),expected);
  assert.equal(cantidadDecimal('0',{cero:true}),0);
  for (const input of ['',null,'0','-1','0.0001','1.2345','1,2.3','NaN','Infinity','1e3','1000000000']) assert.throws(() => cantidadDecimal(input));
});
test('normaliza tonos con coma decimal sin convertir el campo TEXT', () => {
  assert.equal(normalizarTono(' 4,66 '), '4.66');
  assert.equal(normalizarTono('4.66'), '4.66');
  assert.equal(normalizarTono('7,1'), '7.1');
  assert.equal(normalizarTono('10,21'), '10.21');
});
test('solo el nombre del servicio real Color/Diseño habilita tinturas; no inferir categoría ni conceptos manuales', () => {
  for (const nombre of ['Color',' color ','DISEÑO','\tDiseño\n']) assert(admiteTinturas([{servicio_id:'s',servicios_tamara:{nombre,categoria:'Peluqueria'}}]));
  assert(!admiteTinturas([{servicio_id:'s',servicios_tamara:{nombre:'Corte',categoria:'Peluqueria'}}]));
  assert(!admiteTinturas([{servicio_id:'s',servicios_tamara:{nombre:'Esmaltado',categoria:'Uñas'}}]));
  assert(!admiteTinturas([{servicio_id:null,concepto:'Color',servicios_tamara:{nombre:'Color',categoria:'Peluqueria'}}]));
  assert(!admiteTinturas([{servicio_id:null,concepto:'Diseño',servicios_tamara:{nombre:'Diseño',categoria:'Peluqueria'}}]));
  assert(!admiteTinturas([{servicio_id:'s',servicios_tamara:{categoria:'Color'}}]));
  assert(!admiteTinturas([{servicio_id:'s',servicios_tamara:null}]));
  assert(!admiteTinturas([]));
});
test('consumos ordenados y sin duplicados; presentación visible', () => {
  assert.deepEqual(prepararConsumos([{tintura_id:'b',cantidad:'0,5'},{tintura_id:'a',cantidad:'1'}]),[{tintura_id:'a',cantidad:1},{tintura_id:'b',cantidad:.5}]);
  assert.throws(() => prepararConsumos([{tintura_id:'a',cantidad:1},{tintura_id:'a',cantidad:2}]));
  assert.throws(() => prepararConsumos([{tintura_id:'',cantidad:1}]));
  assert.deepEqual(prepararConsumos([]),[]);
  assert.match(etiquetaTintura({tono:'7.1',nombre:'Rubio',gramos_por_unidad:60}),/60 g\/unidad/);
  assert.notEqual(etiquetaTintura({tono:'7.1',gramos_por_unidad:60}),etiquetaTintura({tono:'7.1',gramos_por_unidad:90}));
});
test('carga masiva CSV valida punto/coma, identidad existente y duplicados', () => {
  const csv = `${csvModeloTinturas()}7.1,Rubio,Primont,,60,1,1\n7.1, Rubio , Primont ,,60,2,1\n6.66,Rojo,Fidelité,,60,-1,1`;
  const filas = analizarCsvTinturas(csv);
  const revisadas = validarFilasCargaMasiva(filas, [{ id:'existente', tono:'7.1', nombre:'Rubio', marca:'Primont', linea:null, gramos_por_unidad:60, stock_minimo:1 }]);
  assert.equal(revisadas[3].estado, 'EXISTENTE');
  assert.match(revisadas[4].errores.join(' '), /duplicada/);
  assert.equal(revisadas[5].estado, 'ERROR');
  const csvComa = 'tono,nombre,marca,linea,gramos_por_unidad,cantidad,stock_minimo\n7.1,Rubio,Primont,,60,"3,5",1';
  const coma = validarFilasCargaMasiva(analizarCsvTinturas(csvComa), []);
  assert.equal(coma[0].cantidad, 3.5);
  const csvComaCorta = 'tono,nombre,marca,linea,gramos_por_unidad,cantidad,stock_minimo\n7.1,Rubio,Primont,,60,"0,5",1';
  assert.equal(validarFilasCargaMasiva(analizarCsvTinturas(csvComaCorta), [])[0].cantidad, 0.5);
  const csvPunto = 'tono,nombre,marca,linea,gramos_por_unidad,cantidad,stock_minimo\n7.1,Rubio,Primont,,60,3.5,1';
  assert.equal(validarFilasCargaMasiva(analizarCsvTinturas(csvPunto), [])[0].cantidad, 3.5);
  const csvTonoComa = 'tono,nombre,marca,linea,gramos_por_unidad,cantidad,stock_minimo\n"4,66",Rubio,Primont,,60,1,1';
  const tonoComa = validarFilasCargaMasiva(analizarCsvTinturas(csvTonoComa), [{ tono:'4.66', nombre:'Rubio', marca:'Primont', linea:null, gramos_por_unidad:60 }], []);
  assert.equal(tonoComa[0].tono, '4.66');
  assert.equal(tonoComa[0].estado, 'EXISTENTE');
});
test('respuesta perdida tras confirmar: reintentar el mismo UUID, sin un segundo efecto', async () => {
  const storage = memoria(); const ids = []; const operaciones = new Map(); let primera = true;
  const cliente = { rpc: async (rpc,params) => {
    ids.push(params.p_operacion_id);
    if (!operaciones.has(params.p_operacion_id)) operaciones.set(params.p_operacion_id,{operacion_id:params.p_operacion_id,stock_actual:5});
    if (primera) { primera=false; throw new Error('Timeout tras commit'); }
    return {data:operaciones.get(params.p_operacion_id),error:null};
  }};
  const ejecutar = () => ejecutarOperacion(cliente,'owner','stock','entrada',{cantidad:5},storage,()=>'uuid-estable');
  await assert.rejects(ejecutar,/Timeout/);
  assert.equal(operacionPendiente('owner','stock',storage).id,'uuid-estable');
  await assert.rejects(()=>ejecutarOperacion(cliente,'owner','stock','entrada',{cantidad:6},storage),/pendiente/);
  assert.equal((await ejecutar()).stock_actual,5);
  assert.deepEqual(ids,['uuid-estable','uuid-estable']); assert.equal(operaciones.size,1);
  assert.equal(operacionPendiente('owner','stock',storage),null);
});
test('rechazo de DB libera intento; error de conexión o respuesta incompleta lo conserva', async () => {
  for (const code of ['22023','42501','23505','40001']) {
    const storage=memoria();
    await assert.rejects(()=>ejecutarOperacion({rpc:async()=>({error:{code,message:'rechazo'}})},'u','s','rpc',{},storage,()=>code));
    assert.equal(operacionPendiente('u','s',storage),null);
  }
  for (const response of [{error:{code:'08006',message:'desconectado'}},{error:{message:'fetch failed'}},{data:{},error:null}]) {
    const storage=memoria();
    await assert.rejects(()=>ejecutarOperacion({rpc:async()=>response},'u','s','rpc',{},storage,()=> 'estable'));
    assert.equal(operacionPendiente('u','s',storage).id,'estable');
  }
});
test('aislamiento de intentos por usuario/turno y persistencia previa al envío', async () => {
  const storage=memoria();
  const cliente={rpc:async()=>{throw new Error('offline');}};
  await assert.rejects(()=>ejecutarOperacion(cliente,'u','finalizar:1','rpc',{},storage,()=> 'id1'));
  assert.equal(operacionPendiente('v','finalizar:1',storage),null);
  assert.equal(operacionPendiente('u','finalizar:2',storage),null);
  let calls=0;
  await assert.rejects(()=>ejecutarOperacion({rpc:()=>{calls++;}},'u','s','rpc',{}, {getItem:()=>null,setItem:()=>{throw new Error('storage bloqueado');}},()=> 'id'));
  assert.equal(calls,0);
});
