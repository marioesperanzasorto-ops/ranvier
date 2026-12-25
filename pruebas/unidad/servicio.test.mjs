/*
 * Ranvier (Mielina). Copyright © 2026 Mario Esperanza. Licencia GNU AGPL 3.0 o posterior (LICENSE).
 *
 * El fondo (`src/fondo/servicio.js`) hace el trabajo aunque la ventana del botón se cierre: al dar el permiso de sitios,
 * que la cierra, sigue solo. La pregunta del navegador no se puede contestar en las pruebas de punta a punta, así que aquí
 * se llama a lo que el navegador avisa después (`chrome.permissions.onAdded`). Los datos son inventados.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { chromeFalso } from './chromeFalso.mjs';

const PAGINA = 'https://revista.ejemplo.edu/articulo/7';
const LIBRO = { type: 'book', title: 'Agua y comunidad', author: [{ family: 'Méndez', given: 'Laura' }], issued: { 'date-parts': [[2019]] } };

const chrome = chromeFalso({ pestanas: [{ id: 7, windowId: 1, url: PAGINA, status: 'complete' }] });
const oyentes = {};
const evento = (nombre) => ({ addListener: (fn) => { oyentes[nombre] = fn; } });
const lecturas = [];
let html = '<html></html>';
let traductores = [];
Object.assign(chrome.runtime, {
  onConnect: evento('conectar'),
  onMessage: evento('mensaje'),
  getURL: (ruta) => `chrome-extension://ranvier/${ruta}`,
  getContexts: async () => [{}],
  sendMessage: async ({ tipo }) => ({ resultado: tipo === 'detectar' ? traductores : { referencias: [LIBRO] } }),
});
chrome.permissions.onAdded = evento('permiso');
chrome.scripting = {
  async executeScript({ target }) {
    lecturas.push(target.tabId);
    return [{ result: { html, url: PAGINA, estado: 200 } }];
  },
};
await import('../../src/fondo/servicio.js');

/** Una ventana del botón: lo que recibe, y cómo se cierra. */
function abrirVentana() {
  const puerto = { name: 'ventana', sender: { id: 'ranvier', url: 'chrome-extension://ranvier/ventana/ventana.html' }, recibidos: [] };
  Object.assign(puerto, {
    postMessage: (m) => puerto.recibidos.push(m),
    onMessage: { addListener: (fn) => { puerto.decir = fn; } },
    onDisconnect: { addListener: (fn) => { puerto.cerrar = fn; } },
  });
  oyentes.conectar(puerto);
  return puerto;
}
const hasta = async (condicion) => {
  for (let i = 0; i < 200 && !condicion(); i++) await new Promise((r) => setTimeout(r, 25));
  assert.ok(condicion(), String(condicion));
};
const mielinas = () => chrome.llamadas.filter((l) => l.nombre === 'tabs.create').length;

test('al dar el permiso, sigue solo con la página que lo pidió; sin haberlo pedido, no lee nada', async () => {
  await oyentes.permiso();
  assert.deepEqual(lecturas, []);

  traductores = [{ translatorID: 'uno' }];
  await chrome.storage.session.set({ esperaPermiso: { pestana: 7, url: PAGINA, cuando: Date.now() } });
  await oyentes.permiso();
  await hasta(() => mielinas() === 1);
  assert.deepEqual(lecturas, [7]);
  await oyentes.permiso();
  assert.deepEqual(lecturas, [7], 'una sola vez');

  await chrome.storage.session.set({ esperaPermiso: { pestana: 7, url: PAGINA, cuando: Date.now() - 6 * 60e3 } });
  await oyentes.permiso();
  assert.deepEqual(lecturas, [7], 'uno pedido hace rato ya no cuenta');
});

test('dos ventanas seguidas en la misma página: un solo trabajo, y la segunda muestra cómo va', async () => {
  traductores = [];
  const [primera, antes] = [abrirVentana(), lecturas.length];
  primera.decir({ tipo: 'leer', pestana: 7, url: PAGINA });
  primera.cerrar();
  const segunda = abrirVentana();
  segunda.decir({ tipo: 'leer', pestana: 7, url: `${PAGINA}#parte` });
  assert.equal(segunda.recibidos[0].tipo, 'estado');
  await hasta(() => segunda.recibidos.at(-1).tipo === 'error');
  assert.equal(segunda.recibidos.at(-1).codigo, 'sinReferencias');
  assert.equal(lecturas.length, antes + 2, 'la lectura y su segundo intento');
  assert.equal(primera.recibidos.some((m) => m.tipo === 'error'), false);
});

test('con la ventana cerrada, el error queda en el botón, con su explicación', async () => {
  const ventana = abrirVentana();
  ventana.decir({ tipo: 'leer', pestana: 7, url: PAGINA });
  ventana.cerrar();
  await hasta(() => chrome.insignias.get(7)?.texto === '…');
  await hasta(() => chrome.insignias.get(7)?.texto === '!');
  assert.match(chrome.insignias.get(7).titulo, /^No encontré una referencia aquí\./);
});
