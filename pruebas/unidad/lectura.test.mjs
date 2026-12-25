/*
 * Ranvier (Mielina). Copyright © 2026 Mario Esperanza. Licencia GNU AGPL 3.0 o posterior (LICENSE).
 *
 * Qué se hace con lo que sacaron los traductores (`src/fondo/lectura.js`): mandarlo o explicar por qué no, y cómo se
 * explica (`src/comun/errores.js`). Los datos son inventados.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { chromeFalso } from './chromeFalso.mjs';

chromeFalso();
const { estaCompleta, resolverLectura } = await import('../../src/fondo/lectura.js');
const { explicarError } = await import('../../src/comun/errores.js');

const ARTICULO = { type: 'article-journal', title: 'Las abejas del bosque seco', author: [{ family: 'Ortiz', given: 'Marisol' }], issued: { 'date-parts': [[2021]] } };
const PAGINA_WEB = { type: 'webpage', title: 'Página no encontrada', URL: 'https://ejemplo.edu/x' };
const DOCUMENTO = { url: 'https://ejemplo.edu/x', estado: 200 };
const NADA = { referencias: [], fallo: null, faltaPermiso: null, nadaElegido: false };
const codigo = (resultado, documento = DOCUMENTO) => {
  try {
    return resolverLectura({ ...NADA, ...resultado }, documento).referencias.length;
  } catch (e) {
    return e.codigo;
  }
};

test('una referencia está completa con título, quién y cuándo, en cualquier papel', () => {
  assert.equal(estaCompleta(ARTICULO), true);
  assert.equal(estaCompleta({ ...ARTICULO, author: undefined, director: [{ literal: 'Colectivo Inventado' }] }), true);
  assert.equal(estaCompleta({ ...ARTICULO, author: [] }), false);
  assert.equal(estaCompleta({ ...ARTICULO, issued: undefined }), false);
  assert.equal(estaCompleta(PAGINA_WEB), false);
});

test('sin permiso para otro sitio: si la referencia salió completa, se manda; si no, se pide', () => {
  assert.equal(codigo({ referencias: [ARTICULO], faltaPermiso: 'api.ejemplo.edu' }), 1);
  assert.equal(codigo({ referencias: [{ ...ARTICULO, author: [] }], faltaPermiso: 'api.ejemplo.edu' }), 'faltaPermiso');
  // Una página web sin más seguramente era un artículo que no se pudo leer
  assert.equal(codigo({ referencias: [{ ...ARTICULO, type: 'webpage' }], faltaPermiso: 'api.ejemplo.edu' }), 'faltaPermiso');
  assert.equal(codigo({ faltaPermiso: 'api.ejemplo.edu' }), 'faltaPermiso');
});

test('una página de error no es una referencia; un artículo que se leyó bien, sí, diga lo que diga el sitio', () => {
  assert.equal(codigo({ referencias: [PAGINA_WEB] }, { ...DOCUMENTO, estado: 404 }), 'paginaDeError');
  assert.equal(codigo({}, { ...DOCUMENTO, estado: 503 }), 'paginaDeError');
  assert.equal(codigo({ referencias: [ARTICULO] }, { ...DOCUMENTO, estado: 404 }), 1);
  assert.equal(codigo({ referencias: [PAGINA_WEB] }), 1, 'con el sitio bien, una página web se manda');
});

test('lo demás: no eligió ninguna, tardó, falló o no hay', () => {
  assert.equal(codigo({ nadaElegido: true }), 'ningunaElegida');
  assert.equal(codigo({ fallo: { codigo: 'tardoMucho' } }), 'tardoMucho');
  assert.equal(codigo({ fallo: new Error('se rompió') }), 'falloAlTraducir');
  assert.equal(codigo({ fallo: new Error('uno falló'), referencias: [ARTICULO] }), 1);
  assert.equal(codigo({}), 'sinReferencias');
});

test('cada error se explica con sus datos, y uno desconocido también', () => {
  assert.match(explicarError({ codigo: 'paginaDeError', estado: 404 }).texto, /un error \(404\)/);
  assert.match(explicarError({ codigo: 'faltaPermiso', sitio: 'api.ejemplo.edu' }).texto, /otro sitio \(api\.ejemplo\.edu\)/);
  assert.equal(explicarError({ codigo: 'sinReferencias' }).reintentar, true);
  assert.equal(explicarError({ codigo: 'esMielina' }).titulo, 'Ya estás en Mielina');
  assert.equal(explicarError({ codigo: 'constructor', detalle: 'algo' }).nota, 'Detalle: algo');
});
