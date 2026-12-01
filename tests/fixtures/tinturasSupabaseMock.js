// Fixture exclusiva del navegador de pruebas. No se importa desde la aplicación.
let listener;
const rol = new URLSearchParams(location.search).get('rol') || 'dueno';
const usuario = { id: 'usuario', auth_id: 'owner-test', rol, profesional_id: 'prof-test' };
const fecha = new Date();
const hoy = `${fecha.getFullYear()}-${String(fecha.getMonth()+1).padStart(2,'0')}-${String(fecha.getDate()).padStart(2,'0')}`;
const productos = [
  { id: 'p60', tono: '7.1', nombre: 'Rubio ceniza', marca: 'Marca X', linea: 'Línea Y', gramos_por_unidad: 60, stock_minimo: 2, activa: true, stock_actual: .25 },
  { id: 'p90', tono: '7.1', nombre: 'Rubio ceniza', marca: 'Marca X', linea: 'Línea Y', gramos_por_unidad: 90, stock_minimo: 2, activa: true, stock_actual: 4 }
];
const servicios = [{id:'color', nombre:'Color', categoria:'Peluqueria', activo:true}, {id:'corte', nombre:'Corte', categoria:'Peluqueria',activo:true}];
const turnos = ['color','corte','manual'].map((tipo,i) => ({ id: tipo, cliente_id: 'c', fecha:hoy, hora:`${10+i}:00`, estado:'pendiente', trabajo_estimado:tipo, clientes:{nombre:`Clienta ${tipo}`,telefono:'099000000'} }));
const detalles = turnos.map(t => ({ id:'d-'+t.id, turno_id:t.id, servicio_id:t.id==='manual'?null:t.id, concepto:t.id==='manual'?'Color':t.id, importe:100, orden:1, servicios_tamara:t.id==='manual'?null:{nombre:servicios.find(s=>s.id===t.id).nombre,categoria:servicios.find(s=>s.id===t.id).categoria} }));
const operaciones = new Map();
const movimientos = [];
window.__tinturasMock = { calls:[], failCatalog:false, loseNextResponse:false, productos, turnos, movimientos };
const mock=window.__tinturasMock;
function query(table) {
  const filtros=[]; let update=null;
  const q=new Proxy({}, {get(_,prop) {
    if(prop==='then') return resolve => {
      let data=table==='usuarios'?usuario:table==='turnos_tamara'?turnos:table==='detalles_turnos_tamara'?detalles:table==='servicios_tamara'?servicios:[];
      if(Array.isArray(data)) data=data.filter(row=>filtros.every(([k,v])=>row[k]===v));
      if(update) { mock.calls.push({rpc:'DIRECT_UPDATE',table,update}); data.forEach(row=>Object.assign(row,update)); }
      resolve({data,error:null});
    };
    if(prop==='eq') return (k,v)=>{filtros.push([k,v]);return q;};
    if(prop==='update') return v=>{update=v;return q;};
    return ()=>q;
  }});return q;
}
async function rpc(name,p={}) {
  mock.calls.push({rpc:name,params:structuredClone(p)});
  if(name==='listar_tinturas_tamara') return mock.failCatalog ? {error:{message:'Catálogo no disponible'}} : {data:structuredClone(productos)};
  if(name==='resumen_tinturas_tamara') return {data:{unidades_consumidas:0,consumos:[],bajo_minimo:1,stock_negativo:0}};
  if(name==='historial_tinturas_tamara') return {data:movimientos.filter(m=>(!p.p_turno_id||m.turno_id===p.p_turno_id)&&(!p.p_tintura_id||m.tintura_id===p.p_tintura_id))};
  if(name==='guardar_tintura_tamara') {
    const producto={id:p.p_id,tono:p.p_tono,nombre:p.p_nombre,marca:p.p_marca,linea:p.p_linea,gramos_por_unidad:p.p_gramos_por_unidad,stock_minimo:p.p_stock_minimo,activa:p.p_activa};
    const previo=productos.find(x=>x.id===p.p_id);
    if(previo) Object.assign(previo,producto); else productos.push({...producto,stock_actual:0});
    return {data:p.p_id};
  }
  if(operaciones.has(p.p_operacion_id)) return {data:operaciones.get(p.p_operacion_id)};
  let resultado;
  if(name==='completar_atencion_tamara') {
    const turno=turnos.find(t=>t.id===p.p_turno_id);
    resultado={operacion_id:p.p_operacion_id,turno_id:turno.id,consumos:[]};
    for(const consumo of p.p_tinturas) {
      const producto=productos.find(t=>t.id===consumo.tintura_id); producto.stock_actual-=consumo.cantidad;
      resultado.consumos.push({...consumo,stock_actual:producto.stock_actual});
      movimientos.push({...producto,tintura_id:producto.id,cantidad:-consumo.cantidad,tipo:'consumo_servicio',operacion_id:p.p_operacion_id,movimiento_id:'m'+movimientos.length,turno_id:turno.id,fecha_operacion:hoy,created_at:new Date().toISOString()});
    }
    turno.estado='completado';
  } else if(name==='registrar_entrada_tintura_tamara'||name==='registrar_inventario_tintura_tamara') {
    const producto=productos.find(t=>t.id===p.p_tintura_id);
    if(name.includes('inventario') && producto.stock_actual!==p.p_stock_esperado) return {error:{code:'22023',message:'El stock cambió'}};
    producto.stock_actual=name.includes('entrada')?producto.stock_actual+p.p_cantidad:p.p_stock_contado;
    resultado={operacion_id:p.p_operacion_id,stock_actual:producto.stock_actual};
  } else return {data:[]};
  operaciones.set(p.p_operacion_id,resultado);
  if(mock.loseNextResponse) {mock.loseNextResponse=false;return {error:{message:'Respuesta perdida'}};}
  return {data:resultado};
}
export const supabase={from:query,rpc,
  channel:()=>({on(){return this;},subscribe(){return this;}}),removeChannel(){},
  auth:{getSession:async()=>({data:{session:{user:{id:'owner-test'}}}}),getUser:async()=>({data:{user:{id:'owner-test'}}}),
    onAuthStateChange(cb){listener=cb;return {data:{subscription:{unsubscribe(){}}}};},
    async signOut(){await listener('SIGNED_OUT',null);}}
};
