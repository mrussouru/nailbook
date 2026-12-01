// Vite debe estar en localhost. Todo Supabase se reemplaza; cualquier red externa se bloquea.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const mock=await readFile(new URL('./fixtures/tinturasSupabaseMock.js',import.meta.url),'utf8');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || '/usr/bin/google-chrome',args:['--no-sandbox']});
let fallos=0;
async function pagina(width,rol='dueno') {
  const page=await browser.newPage({viewport:{width,height:900}});
  page.on('dialog',d=>d.accept());
  page.on('pageerror',e=>{console.error('PAGE ERROR',e);fallos++;});
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(!['127.0.0.1','localhost'].includes(url.hostname)) return route.abort();
    if(url.pathname.startsWith('/src/supabaseClient')) return route.fulfill({contentType:'application/javascript',body:mock});
    return route.continue();
  });
  await page.goto(`http://127.0.0.1:5173/panel?rol=${rol}`);
  await page.locator('header').waitFor();
  return page;
}
async function menu(page,width) {if(width<768) await page.getByRole('button',{name:'Abrir menú'}).click();}
async function sinOverflow(page,contexto) {
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`desborde ${contexto}`);
}
try {
 for(const width of [320,390,768,1280]) {
  const page=await pagina(width);
  await page.getByRole('combobox',{name:'Vista',exact:true}).selectOption('administracion');
  await menu(page,width);
  assert.equal(await page.getByRole('button',{name:'🎨 Tinturas',exact:true}).count(),0);
  await page.getByRole('combobox',{name:'Vista',exact:true}).selectOption('mi-espacio');
  if(width>=768) await menu(page,width);
  await page.getByRole('button',{name:'🎨 Tinturas',exact:true}).click();
  await page.getByRole('heading',{name:'Tinturas',exact:true}).waitFor();
  await page.getByRole('button',{name:'Entrada',exact:true}).first().waitFor();
  await sinOverflow(page,`catálogo ${width}`);
  await page.getByRole('button',{name:'Nueva tintura',exact:true}).click();
  await page.getByLabel('Tono',{exact:true}).fill('8.0');await page.getByLabel('Nombre',{exact:true}).fill('Rubio claro');
  await page.getByLabel('Gramos por unidad (opcional)').fill('90');
  await page.getByRole('button',{name:'Guardar tintura',exact:true}).click();
  await page.getByRole('heading',{name:'8.0 · Rubio claro'}).waitFor();
  await page.getByRole('button',{name:'Entrada',exact:true}).first().click();
  await page.getByLabel('Unidades que ingresan').fill('1,25');
  await page.evaluate(()=>{window.__tinturasMock.loseNextResponse=true;});
  await page.getByRole('button',{name:'Registrar',exact:true}).click();
  await page.getByRole('button',{name:'Reintentar operación guardada'}).click();
  await page.getByText('Operación confirmada.',{exact:false}).waitFor();
  const entradas=await page.evaluate(()=>window.__tinturasMock.calls.filter(c=>c.rpc==='registrar_entrada_tintura_tamara'));
  assert.equal(entradas.length,2);assert.equal(entradas[0].params.p_operacion_id,entradas[1].params.p_operacion_id);assert.equal(entradas[0].params.p_cantidad,1.25);
  await page.getByRole('button',{name:'Inventario',exact:true}).first().click();
  await page.getByLabel('Unidades contadas').fill('3,5');await sinOverflow(page,`inventario ${width}`);
  await page.getByRole('button',{name:'Registrar',exact:true}).click();await page.getByText('Operación registrada.',{exact:false}).waitFor();
  await page.screenshot({path:`/tmp/tinturas-catalogo-${width}.png`,fullPage:true});
  await page.getByRole('button',{name:'Ir a Mi agenda',exact:true}).click();
  await page.getByRole('button',{name:/Clienta corte/}).click();
  assert.equal(await page.getByRole('region',{name:'Tinturas utilizadas',exact:true}).count(),0);
  await page.getByRole('button',{name:/COMPLETAR ATENCIÓN/}).click();await page.getByText('Atención completada por',{exact:false}).waitFor();
  await page.getByRole('button',{name:/Volver/}).first().click();
  await page.getByRole('button',{name:/Clienta manual/}).click();
  assert.equal(await page.getByRole('region',{name:'Tinturas utilizadas',exact:true}).count(),0);
  await page.getByRole('button',{name:/Volver/}).first().click();
  await page.getByRole('button',{name:/Clienta color/}).click();
  await page.getByRole('button',{name:'Agregar tintura',exact:true}).click();
  await page.getByRole('combobox',{name:'Tintura 1',exact:true}).selectOption('p60');
  await page.getByRole('textbox',{name:'Unidades tintura 1',exact:true}).fill('4,5');
  await page.getByText('El stock quedará negativo.',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Agregar tintura',exact:true}).click();
  assert.equal(await page.getByRole('combobox',{name:'Tintura 2',exact:true}).locator('option[value="p60"]').count(),0);
  await page.getByRole('combobox',{name:'Tintura 2',exact:true}).selectOption('p90');
  await page.getByRole('button',{name:'0.25',exact:true}).last().click();
  await sinOverflow(page,`consumo ${width}`);
  await page.screenshot({path:`/tmp/tinturas-consumo-${width}.png`,fullPage:true});
  await page.evaluate(()=>{window.__tinturasMock.loseNextResponse=true;});
  await page.getByRole('button',{name:/COMPLETAR ATENCIÓN/}).click();
  await page.getByRole('button',{name:'Reintentar finalización guardada'}).click();
  await page.getByText('Atención completada por',{exact:false}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Agregar tintura',exact:true}).count(),0);
  const finales=await page.evaluate(()=>window.__tinturasMock.calls.filter(c=>c.rpc==='completar_atencion_tamara'));
  const color=finales.filter(c=>c.params.p_turno_id==='color');assert.equal(color.length,2);assert.equal(color[0].params.p_operacion_id,color[1].params.p_operacion_id);
  assert.equal(color[0].params.p_tinturas.length,2);
  assert.equal(await page.evaluate(()=>window.__tinturasMock.calls.filter(c=>c.rpc==='DIRECT_UPDATE'&&c.update.estado==='completado').length),0);
  assert.equal(await page.evaluate(()=>window.__tinturasMock.movimientos.length),2);
  await sinOverflow(page,`completada ${width}`);await page.close();
  const profesional=await pagina(width,'profesional');await menu(profesional,width);
  assert.equal(await profesional.getByRole('combobox',{name:'Vista',exact:true}).count(),0);
  assert.equal(await profesional.getByRole('button',{name:'🎨 Tinturas',exact:true}).count(),0);
  await profesional.close();console.log(`PASS ${width}px: catálogo, formularios, decimales, reintento, Color, manual, Corte, profesional`);
 }
 const page=await pagina(390);
 await page.evaluate(()=>{window.__tinturasMock.failCatalog=true;});
 await page.getByRole('button',{name:/Clienta color/}).click();
 await page.getByText('Catálogo no disponible',{exact:false}).waitFor();
 await page.getByRole('button',{name:/COMPLETAR ATENCIÓN/}).click();
 await page.getByText('Indicá las tinturas utilizadas',{exact:false}).waitFor();
 assert.equal(await page.evaluate(()=>window.__tinturasMock.calls.filter(c=>c.rpc==='completar_atencion_tamara').length),0);
 await page.getByLabel('No utilicé tinturas').check();await page.getByRole('button',{name:/COMPLETAR ATENCIÓN/}).click();
 await page.getByText('Atención completada por',{exact:false}).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.__tinturasMock.calls.find(c=>c.rpc==='completar_atencion_tamara').params.p_tinturas),[]);
 await page.close();console.log('PASS error de catálogo: elección explícita sin tinturas');
 assert.equal(fallos,0);
} finally {await browser.close();}
