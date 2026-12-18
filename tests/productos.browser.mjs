// Solo localhost; reemplaza Supabase y bloquea toda conexión externa.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = await readFile(new URL('./fixtures/tinturasSupabaseMock.js', import.meta.url), 'utf8');
const mock = base + `
const catalogo = [{ id:'kit', nombre:'Kit Shampoo + Acondicionador 500 ml', descripcion:'', precio_actual:750, costo_actual:404.5, activo:true }];
const ventas = [];
const fromOriginal = supabase.from, rpcOriginal = supabase.rpc;
window.__productos = {ventas, catalogo, inserts:[], rpcs:[], updates:[]};
supabase.schema = () => supabase;
supabase.from = table => {
 if (!['productos','ventas_productos','clientes','clientes_resumen'].includes(table)) return fromOriginal(table);
 let filtros=[], inicio=0, fin=999, single=false, insert=null, update=null;
 const q = new Proxy({}, {get(_, prop) {
  if(prop==='then') return resolve => {
   let filas = table==='productos' ? catalogo : table==='ventas_productos' ? ventas : [{id:'c',nombre:'Clienta prueba local',telefono:'099000000'}];
   if(insert) { window.__productos.inserts.push(insert); const p=catalogo[0]; filas.push({...insert,precio_unitario:p.precio_actual,costo_unitario:p.costo_actual,fecha_venta:new Date().toISOString(),created_at:new Date().toISOString(),anulada:false,productos:{nombre:p.nombre},clientes:{nombre:'Clienta prueba local'}}); filtros.push(['id',insert.id]); }
   filas=filas.filter(r=>filtros.every(([k,v])=>r[k]===v));
   if(update) {window.__productos.updates.push({table,update});filas.forEach(r=>Object.assign(r,update));}
   resolve({data:structuredClone(single ? filas[0] : filas.slice(inicio,fin+1)), error:null});
  };
  if(prop==='eq') return (k,v)=>{filtros.push([k,v]);return q;};
  if(prop==='range') return (a,b)=>{inicio=a;fin=b;return q;};
  if(prop==='single') return ()=>{single=true;return q;};
  if(prop==='insert') return v=>{insert=v;return q;};
  if(prop==='update') return v=>{update=v;return q;};
  return ()=>q;
 }}); return q;
};
supabase.rpc = async (name,p) => {
 if(name!=='anular_venta_producto') return rpcOriginal(name,p);
 window.__productos.rpcs.push({name,p});
 const v=ventas.find(v=>v.id===p.p_venta_id);
 Object.assign(v,{anulada:true,anulada_at:new Date().toISOString(),motivo_anulacion:p.p_motivo});
 return {data:v.id,error:null};
};
`;
const browser = await chromium.launch({ headless:true, executablePath:process.env.CHROME_PATH || '/usr/bin/google-chrome', args:['--no-sandbox'] });
try {
 for (const width of [390,1280]) {
  const page = await browser.newPage({viewport:{width,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*', route => {
   const url = new URL(route.request().url());
   if(!['localhost','127.0.0.1'].includes(url.hostname)) return route.abort();
   if(url.pathname.startsWith('/src/supabaseClient')) return route.fulfill({contentType:'application/javascript',body:mock});
   return route.continue();
  });
  await page.goto('http://127.0.0.1:5173/panel');
  await page.locator('header').waitFor();
  if(width<768) await page.getByRole('button',{name:'Abrir menú'}).click();
  await page.getByRole('button',{name:'🛍️ Productos',exact:true}).click();
  await page.getByText('46,07%',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Registrar venta',exact:true}).click();
  await page.getByPlaceholder('Escribí al menos 3 letras o dígitos').fill('Clienta');
  await page.getByRole('button',{name:/Clienta prueba local/}).click();
  await page.getByLabel('Cantidad',{exact:true}).fill('2');
  await page.getByRole('button',{name:'Confirmar venta',exact:true}).click();
  await page.getByText(/Venta registrada\./).waitFor();
  const insert = await page.evaluate(()=>window.__productos.inserts[0]);
  assert.equal(insert.precio_unitario,0); assert.equal(insert.costo_unitario,0);
  assert.equal(insert.turno_id,null);assert.equal(insert.turno_tamara_id,null);
  await page.getByRole('button',{name:'Editar producto',exact:true}).click();
  await page.getByLabel('Precio actual',{exact:true}).fill('900');
  await page.getByRole('button',{name:'Guardar producto',exact:true}).click();
  await page.getByText(/Producto actualizado\./).waitFor();
  assert.equal(await page.evaluate(()=>window.__productos.ventas[0].precio_unitario),750);
  await page.getByRole('button',{name:'Anular',exact:true}).click();
  await page.getByLabel('Motivo obligatorio').fill('   ');
  await page.getByRole('button',{name:'Confirmar anulación',exact:true}).click();
  await page.getByText('El motivo es obligatorio.',{exact:true}).waitFor();
  await page.getByLabel('Motivo obligatorio').fill('Error de carga');
  await page.getByRole('button',{name:'Confirmar anulación',exact:true}).click();
  await page.getByText(/Venta anulada\./).waitFor();
  await page.getByRole('combobox',{name:/^Estado/}).selectOption('anuladas');
  await page.getByText(/Motivo: Error de carga/).waitFor();
  assert.equal(await page.evaluate(()=>window.__productos.rpcs.length),1);
  assert.equal(await page.evaluate(()=>window.__productos.updates.filter(x=>x.table==='ventas_productos').length),0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:'/tmp/productos-'+width+'.png',fullPage:true});
  assert.deepEqual(errors,[]);
  console.log('PASS Productos '+width+'px: snapshot simulado, sin turno, edición, RPC anulación, filtros y sin desborde');
  await page.close();
 }
} finally { await browser.close(); }
