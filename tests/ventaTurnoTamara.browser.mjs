// Solo localhost. Supabase simulado; ninguna venta real ni conexión externa.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = await readFile(new URL('./fixtures/tinturasSupabaseMock.js', import.meta.url), 'utf8');
const mock = base + `
const fromOriginal = supabase.from, rpcOriginal = supabase.rpc;
window.__ventaTurno = { inserts:[], orden:[], fail:false };
supabase.from = table => {
 if(table==='productos') { const q={select(){return q;},eq(){return q;},order(){return Promise.resolve({data:[{id:'kit',nombre:'Kit Shampoo',precio_actual:750}]});}}; return q; }
 if(table==='ventas_productos') { const q={insert(v){window.__ventaTurno.inserts.push(v);window.__ventaTurno.orden.push('venta');return q;},select(){return q;},single(){return Promise.resolve(window.__ventaTurno.fail ? {error:{message:'Venta rechazada'}} : {data:{id:'venta',precio_unitario:750,costo_unitario:404.5,cantidad:2}});}};return q; }
 return fromOriginal(table);
};
supabase.rpc=async (name,p)=>{
 if(name==='completar_atencion_tamara') {window.__ventaTurno.orden.push('culminar');await new Promise(r=>setTimeout(r,150));}
 return rpcOriginal(name,p);
};
`;
const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || '/usr/bin/google-chrome',args:['--no-sandbox']});
try {
 for(const caso of ['sin','con','error','reintento']) {
  const page=await browser.newPage({viewport:{width:390,height:900}});
  const errores=[];page.on('pageerror',e=>errores.push(e.message));page.on('dialog',d=>d.accept());
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(!['127.0.0.1','localhost'].includes(url.hostname)) return route.abort();
   if(url.pathname.startsWith('/src/supabaseClient')) return route.fulfill({contentType:'application/javascript',body:mock});
   return route.continue();
  });
  await page.goto('http://127.0.0.1:5173/panel');
  await page.getByRole('button',{name:/Clienta corte/}).click();
  await page.getByText('Sin productos vendidos',{exact:true}).waitFor();
  if(caso!=='sin') {
   await page.getByRole('button',{name:'Agregar producto',exact:true}).click();
   await page.getByRole('combobox',{name:/Producto vendido/}).selectOption('kit');
   await page.getByLabel('Cantidad de productos').fill('2');
   await page.getByText(/Precio actual de referencia/).waitFor();
  }
  if(caso==='error') await page.evaluate(()=>{window.__ventaTurno.fail=true;});
  if(caso==='reintento') await page.evaluate(()=>{window.__tinturasMock.loseNextResponse=true;});
  // Dos eventos sin esperar un render: el ref debe impedir la segunda RPC.
  await page.getByRole('button',{name:/COMPLETAR ATENCIÓN/}).evaluate(b=>{b.click();b.click();});
  if(caso==='reintento') {
   await page.getByRole('button',{name:'Reintentar finalización guardada'}).click();
  }
  await page.getByText('Atención completada por',{exact:false}).waitFor();
  if(caso==='error') await page.getByText(/El turno se culminó, pero no se pudo registrar la venta del producto/).waitFor();
  else if(caso!=='sin') await page.getByText(/El turno se culminó y la venta del producto quedó registrada/).waitFor();
  const info=await page.evaluate(()=>window.__ventaTurno);
  assert.deepEqual(info.orden, caso==='sin'?['culminar']:caso==='reintento'?['culminar','culminar','venta']:['culminar','venta']);
  assert.equal(info.inserts.length,caso==='sin'?0:1);
  if(caso!=='sin') {
   const v=info.inserts[0];assert.equal(v.cliente_id,'c');assert.equal(v.producto_id,'kit');assert.equal(v.cantidad,2);
   assert.equal(v.turno_tamara_id,'corte');assert.equal(v.turno_id,null);assert.equal(v.precio_unitario,0);assert.equal(v.costo_unitario,0);
  }
  if(caso==='error') assert.equal(await page.getByRole('alert').count(),0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errores,[]);
  console.log('PASS culminación '+caso+': orden, payload, mensajes, doble submit y móvil');
  await page.close();
 }
} finally {await browser.close();}
