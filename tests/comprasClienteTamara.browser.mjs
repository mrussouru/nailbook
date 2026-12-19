// Prueba local: reemplaza Supabase y bloquea toda conexión externa.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base=await readFile(new URL('./fixtures/tinturasSupabaseMock.js',import.meta.url),'utf8');
const mock=base+`
const originalFrom=supabase.from, originalRpc=supabase.rpc;
window.__compras={error:false};
supabase.rpc=(name,p)=>name==='clientes_tamara_resumen'?Promise.resolve({data:[{cliente_id:'c',nombre:'Clienta ficha',total_gastado:11500,ticket_promedio:5750,cantidad_visitas:2}]}):name==='historial_cliente_tamara'?Promise.resolve({data:[]}):originalRpc(name,p);
supabase.from=table=>{
 if(table!=='ventas_productos' && table!=='clientes') return originalFrom(table);
 let inicio=0, resumen=false;
 const q=new Proxy({}, {get(_,prop){
  if(prop==='then') return resolve=>resolve(table==='clientes'?{data:{id:'c',nombre:'Clienta ficha',origen:''},error:null}:window.__compras.error && resumen?{error:{message:'Error simulado'}}:{data:inicio===0?[{id:'venta',cantidad:1,precio_unitario:750,anulada:false,fecha_venta:new Date().toISOString(),productos:{nombre:'Kit'}}]:[],error:null});
  if(prop==='select') return campos=>{resumen=campos==='id,cantidad,precio_unitario,anulada';return q;};
  if(prop==='range') return a=>{inicio=a;return q;};
  return ()=>q;
 }});return q;
};
`;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',args:['--no-sandbox']});
try {
 for(const width of [390,1280]) {
  const page=await browser.newPage({viewport:{width,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(!['localhost','127.0.0.1'].includes(url.hostname)) return route.abort();
   if(url.pathname.startsWith('/src/supabaseClient')) return route.fulfill({contentType:'application/javascript',body:mock});
   return route.continue();
  });
  await page.goto('http://127.0.0.1:5173/panel');await page.locator('header').waitFor();
  if(width<768) await page.getByRole('button',{name:'Abrir menú'}).click();
  await page.getByRole('button',{name:'👩 Mis clientas',exact:true}).click();
  await page.getByText('$11.500',{exact:true}).waitFor();
  await page.getByText('Clienta ficha',{exact:true}).click();
  const resumen=page.getByRole('region',{name:'Total gastado de la clienta'});
  await resumen.getByText('$12.250',{exact:true}).waitFor();
  await resumen.getByText('Servicios $11.500 · Productos $750',{exact:true}).waitFor();
  await page.getByText('Ticket promedio por atención',{exact:true}).waitFor();
  await page.getByText('$5.750',{exact:true}).waitFor();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByRole('button',{name:/Volver/}).first().click();
  await page.getByText('$11.500',{exact:true}).waitFor();
  await page.evaluate(()=>{window.__compras.error=true;});
  await page.getByText('Clienta ficha',{exact:true}).click();
  await resumen.getByText(/No se pudo obtener el total/).waitFor();
  assert.equal(await resumen.getByText('$12.250',{exact:true}).count(),0);
  await page.evaluate(()=>{window.__compras.error=false;});
  await page.getByRole('button',{name:'Reintentar total'}).click();
  await resumen.getByText('$12.250',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS ficha Tamara '+width+'px: total/desglose, ticket intacto, listado intacto, error/reintento, sin desborde');
  await page.close();
 }
}finally{await browser.close();}
