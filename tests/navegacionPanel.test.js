import test from 'node:test';
import assert from 'node:assert/strict';
import { inicioPanel, destinoCambioModo, vistaEnModo, tamaraDueno, accesosPrincipalesDueno, equipoDueno, finanzasDueno, opcionesProfesional } from '../src/utils/navegacionPanel.js';

test('cada inicio de dueño vuelve a Mi agenda; profesionales mantienen calendario', () => {
  assert.equal(inicioPanel('dueno'), 'agenda-tamara');
  assert.equal(inicioPanel('profesional'), 'calendario');
  assert.equal(inicioPanel('dueno', 'administracion'), 'dashboard');
  assert.equal(inicioPanel('profesional', 'administracion'), 'calendario');
});

test('todas las pantallas administrativas vuelven a Mi agenda al cambiar de modo', () => {
  for (const [vista] of [...accesosPrincipalesDueno, ...equipoDueno, ...finanzasDueno]) {
    assert.equal(destinoCambioModo(vista, 'mi-espacio'), 'agenda-tamara');
    assert.equal(destinoCambioModo(vista, 'administracion'), vista);
  }
});

test('las cinco pantallas propias se conservan en Mi espacio y salen a Dashboard', () => {
  assert.equal(tamaraDueno.length, 5);
  for (const [vista] of tamaraDueno) {
    assert.equal(destinoCambioModo(vista, 'mi-espacio'), vista);
    assert.equal(destinoCambioModo(vista, 'administracion'), 'dashboard');
  }
});

test('el menú profesional conserva sus herramientas y no incluye vistas de Tamara', () => {
  assert.deepEqual(opcionesProfesional.map(([vista]) => vista), ['calendario', 'listado', 'atencion', 'liquidaciones', 'rendiciones']);
  for (const [vista] of opcionesProfesional) assert.equal(vistaEnModo(vista, 'mi-espacio'), false);
});
