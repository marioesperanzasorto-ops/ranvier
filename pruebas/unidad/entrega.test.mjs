/*
 * Ranvier (Mielina). Copyright © 2026 Mario Esperanza. Licencia GNU AGPL 3.0 o posterior (LICENSE).
 *
 * La entrega a Mielina (`src/fondo/entrega.js`): se enfoca una biblioteca ya abierta con el puente vivo, o se abre una
 * nueva que pide los envíos cuando está lista; la respuesta va a la insignia. Los datos son inventados.
 *
 * El 25-12-2026 (1.0.1) el único envío pasó a ser una fila: la segunda referencia borraba a la primera, y la de una
 * pestaña que se cerraba se perdía. Las pruebas que fijaban un solo lugar se corrigieron por eso.
 */

import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { chromeFalso } from './chromeFalso.mjs';

const { entregar, enviosParaPestana, marcarMostrado, alResponderMielina, insigniaDelResultado, patronesDeLaBiblioteca } = await import('../../src/fondo/entrega.js');

const REFERENCIAS = [{ type: 'book', title: 'Historia de un pueblo que no existe', author: [{ family: 'Herrera', given: 'Julio' }] }];
const PAGINA = 'https://catalogo.ejemplo.edu/libro/12';
const ORIGEN = { id: 1, windowId: 1, url: PAGINA };

mock.timers.enable({ apis: ['setTimeout', 'Date'] });
const reposo = () => new Promise((r) => setImmediate(r));

test('la biblioteca se busca en las mismas direcciones donde el manifiesto pone el puente', () => {
  assert.deepEqual(patronesDeLaBiblioteca(), ['https://mielinapp.com/biblioteca*']);
});

test('sin una biblioteca abierta: abre una pestaña nueva, que pide el envío cuando está lista', async () => {
  const chrome = chromeFalso({ pestanas: [ORIGEN, { id: 2, windowId: 1, url: 'https://mielinapp.com/editor' }] });
  const resultado = await entregar({ referencias: REFERENCIAS, pagina: PAGINA, pestanaOrigen: 1 });
  assert.equal(resultado.nueva, true);
  const creada = chrome.llamadas.find((l) => l.nombre === 'tabs.create');
  assert.deepEqual(creada.args, [{ url: 'https://mielinapp.com/biblioteca', active: true }]);
  // El editor de Mielina no se toca: no es la biblioteca
  assert.equal(chrome.llamadas.some((l) => l.nombre === 'tabs.sendMessage'), false);

  const [envio, ...otros] = await enviosParaPestana(resultado.pestana);
  assert.deepEqual(envio.referencias, REFERENCIAS);
  assert.equal(envio.pagina, PAGINA);
  assert.deepEqual(otros, []);
  assert.deepEqual(await enviosParaPestana(2), [], 'ya lo tiene una biblioteca que sigue abierta');
});

test('con una biblioteca abierta y su puente vivo: se le entrega y se enfoca, sin abrir otra', async () => {
  const chrome = chromeFalso({
    pestanas: [ORIGEN, { id: 5, windowId: 2, url: 'https://mielinapp.com/biblioteca' }],
    respuestas: (id, mensaje) => (id === 5 && mensaje.tipo === 'ranvier/entregar' ? { recibido: true, vistaLista: true } : undefined),
  });
  const resultado = await entregar({ referencias: REFERENCIAS, pagina: PAGINA, pestanaOrigen: 1 });
  assert.deepEqual(resultado, { pestana: 5, nueva: false, lista: true });
  assert.equal(chrome.llamadas.some((l) => l.nombre === 'tabs.create'), false);
  assert.deepEqual(chrome.llamadas.find((l) => l.nombre === 'tabs.update').args, [5, { active: true }]);
  assert.deepEqual(chrome.llamadas.find((l) => l.nombre === 'windows.update').args, [2, { focused: true }]);
  const [envio] = chrome.llamadas.filter((l) => l.nombre === 'tabs.sendMessage');
  assert.deepEqual(envio.args[1].envio.referencias, REFERENCIAS);
});

test('una biblioteca abierta antes de instalar Ranvier (sin puente): se abre otra', async () => {
  const chrome = chromeFalso({ pestanas: [ORIGEN, { id: 5, windowId: 1, url: 'https://mielinapp.com/biblioteca' }] });
  const resultado = await entregar({ referencias: REFERENCIAS, pagina: PAGINA, pestanaOrigen: 1 });
  assert.equal(resultado.nueva, true);
  assert.equal(chrome.llamadas.filter((l) => l.nombre === 'tabs.sendMessage').length, 1);
});

test('primero la biblioteca de la misma ventana', async () => {
  const chrome = chromeFalso({
    pestanas: [
      ORIGEN,
      { id: 5, windowId: 2, url: 'https://mielinapp.com/biblioteca', lastAccessed: 200 },
      { id: 6, windowId: 1, url: 'https://mielinapp.com/biblioteca?coleccion=3', lastAccessed: 100 },
    ],
    respuestas: () => ({ recibido: true }),
  });
  assert.deepEqual(await entregar({ referencias: REFERENCIAS, pagina: PAGINA, pestanaOrigen: 1 }), { pestana: 6, nueva: false, lista: false });
  assert.equal(chrome.llamadas.find((l) => l.nombre === 'tabs.sendMessage').args[0], 6);
});

test('lo que no cabe en el contrato no se entrega', async () => {
  chromeFalso({ pestanas: [ORIGEN] });
  await assert.rejects(entregar({ referencias: [], pagina: PAGINA }), (e) => e.codigo === 'ninguna');
  await assert.rejects(entregar({ referencias: Array(201).fill(REFERENCIAS[0]), pagina: PAGINA }), (e) => e.codigo === 'demasiadas');
});

test('la respuesta de Mielina: se olvida el envío y va a la insignia de las dos pestañas', async () => {
  const chrome = chromeFalso({ pestanas: [ORIGEN] });
  const { pestana } = await entregar({ referencias: REFERENCIAS, pagina: PAGINA, pestanaOrigen: 1 });
  const [envio] = await enviosParaPestana(pestana);

  assert.equal(await alResponderMielina({ id: 'otro', resultado: { guardadas: 1, yaEstaban: 0, omitidas: 0 } }, pestana), null);
  const respuesta = await alResponderMielina({ id: envio.id, resultado: { guardadas: 1, yaEstaban: 0, omitidas: 0 } }, pestana);
  assert.deepEqual(respuesta, { guardadas: 1, yaEstaban: 0, omitidas: 0 });
  assert.deepEqual(await enviosParaPestana(pestana), []);
  for (const id of [1, pestana]) {
    assert.equal(chrome.insignias.get(id).texto, '1');
    assert.match(chrome.insignias.get(id).titulo, /^Mielina guardó 1 referencia\./);
  }
  // Antes de que el navegador duerma el fondo (30 segundos), la insignia se borra
  mock.timers.tick(25e3);
  await reposo();
  assert.equal(chrome.insignias.get(1).texto, '');
});

test('una respuesta con datos raros no se acepta', async () => {
  chromeFalso({ pestanas: [ORIGEN] });
  const { pestana } = await entregar({ referencias: REFERENCIAS, pagina: PAGINA, pestanaOrigen: 1 });
  const [envio] = await enviosParaPestana(pestana);
  assert.equal(await alResponderMielina({ id: envio.id, resultado: { guardadas: -3 } }, pestana), null);
  assert.equal((await enviosParaPestana(pestana)).length, 1);
});

test('el texto de la insignia', () => {
  assert.deepEqual(insigniaDelResultado({ guardadas: 2, yaEstaban: 0, omitidas: 0 }), { texto: '2', titulo: 'Mielina guardó 2 referencias.', exito: true });
  assert.deepEqual(insigniaDelResultado({ guardadas: 0, yaEstaban: 1, omitidas: 0 }), { texto: '0', titulo: 'Mielina guardó 0 referencias; 1 ya estaba.', exito: false });
  assert.deepEqual(insigniaDelResultado({ guardadas: 1, yaEstaban: 2, omitidas: 1 }), { texto: '1', titulo: 'Mielina guardó 1 referencia; 2 ya estaban; 1 no se pudo guardar.', exito: true });
  assert.deepEqual(insigniaDelResultado({ cancelado: true }), { texto: '–', titulo: 'Mielina no guardó nada: se canceló.', exito: false });
});

/** Una Mielina que está lista o no, según `lista`. */
const conBiblioteca = (lista) => chromeFalso({
  pestanas: [ORIGEN, { id: 5, windowId: 1, url: 'https://mielinapp.com/biblioteca' }],
  respuestas: () => ({ recibido: true, vistaLista: lista }),
});
const mandar = (title) => entregar({ referencias: [{ type: 'book', title }], pagina: PAGINA, pestanaOrigen: 1 });
const titulos = (envios) => envios.map((e) => e.referencias[0].title);

test('dos seguidas: las dos esperan, en orden, y cada una sale con su respuesta', async () => {
  conBiblioteca(false);
  await Promise.all([mandar('Primera'), mandar('Segunda')]);
  const envios = await enviosParaPestana(5);
  assert.deepEqual(titulos(envios), ['Primera', 'Segunda']);
  await alResponderMielina({ id: envios[0].id, resultado: { guardadas: 1, yaEstaban: 0, omitidas: 0 } }, 5);
  assert.deepEqual(titulos(await enviosParaPestana(5)), ['Segunda']);
});

test('sin haber entrado: la recibe la primera biblioteca que esté lista, aunque se cierre la que se abrió', async () => {
  const chrome = conBiblioteca(false);
  await mandar('La que espera');
  chrome.pestanas.splice(1, 1, { id: 9, windowId: 1, url: 'https://mielinapp.com/biblioteca' });
  assert.deepEqual(titulos(await enviosParaPestana(9)), ['La que espera']);
});

test('si se cierra la pestaña que las tenía: la que ya se vio no vuelve a salir; la que esperaba su turno, sí', async () => {
  const chrome = conBiblioteca(true);
  await mandar('La que se vio');
  await mandar('La que esperaba');
  await marcarMostrado((await enviosParaPestana(5))[0].id);
  chrome.pestanas.push({ id: 9, windowId: 1, url: 'https://mielinapp.com/biblioteca' });
  assert.deepEqual(await enviosParaPestana(9), [], 'mientras esté abierta, son suyas');
  assert.deepEqual(titulos(await enviosParaPestana(5)), ['La que se vio', 'La que esperaba'], 'al recargarla, también');
  chrome.pestanas.find((p) => p.id === 5).url = 'https://mielinapp.com/';
  assert.deepEqual(titulos(await enviosParaPestana(9)), ['La que esperaba']);
});

test('espera una hora, no más', async () => {
  conBiblioteca(false);
  await mandar('Vieja');
  mock.timers.tick(59 * 60e3);
  await mandar('Nueva');
  assert.deepEqual(titulos(await enviosParaPestana(5)), ['Vieja', 'Nueva']);
  mock.timers.tick(2 * 60e3);
  assert.deepEqual(titulos(await enviosParaPestana(5)), ['Nueva']);
});

test('una biblioteca que el navegador descargó: se enfoca, para que se cargue, y no se abre otra', async () => {
  const chrome = chromeFalso({ pestanas: [ORIGEN, { id: 5, windowId: 1, url: 'https://mielinapp.com/biblioteca', discarded: true }] });
  assert.deepEqual(await mandar('Dormida'), { pestana: 5, nueva: false, lista: false });
  assert.equal(chrome.llamadas.some((l) => l.nombre === 'tabs.create' || l.nombre === 'tabs.sendMessage'), false);
  assert.deepEqual(titulos(await enviosParaPestana(5)), ['Dormida']);
});
