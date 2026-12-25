/*
 * Ranvier (Mielina). Copyright © 2026 Mario Esperanza. Licencia GNU AGPL 3.0 o posterior (LICENSE).
 *
 * Ninguna referencia se pierde: los ejemplos que cada traductor de Zotero trae en su propio archivo (unas 3000
 * referencias), por la conversión de Ranvier. Hasta la 1.0.0 se perdían 85, porque el esquema de Zotero que iba en el
 * paquete era de 2021 y no conocía los preprints, los conjuntos de datos ni las normas; las demás pruebas no lo notaban.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { RAIZ, revisarEsquema } from '../../scripts/compilar.mjs';
import { prepararZotero } from './entornoZotero.mjs';

const Zotero = prepararZotero();
await import('../../src/comun/cslJson.js');
const { aCslJson, elementoACslJson } = globalThis.RanvierCsl;
const AHORA = new Date('2026-12-25T15:00:00Z');
const VENDOR = path.join(RAIZ, 'vendor');

test('el esquema de Zotero es el que piden sus utilidades', () => {
  const declarado = execFileSync('git', ['-C', path.join(VENDOR, 'utilities'), 'ls-tree', 'HEAD', 'resource/schema/global'], { encoding: 'utf8' });
  const usado = execFileSync('git', ['-C', path.join(VENDOR, 'zotero-schema'), 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  assert.ok(declarado.includes(usado), `las utilidades piden ${declarado}`);
  // La compilación también lo revisa, y se detiene si no coinciden
  assert.doesNotThrow(() => revisarEsquema());
  assert.throws(() => revisarEsquema('b5b3f51'), /esquema/);
});

test('todos los tipos de Zotero que son una referencia llegan, cada uno con un tipo de CSL', async () => {
  const esquema = JSON.parse(await readFile(path.join(VENDOR, 'zotero-schema', 'schema.json'), 'utf8'));
  const tipos = esquema.itemTypes.map((t) => t.itemType).filter((t) => !['note', 'attachment', 'annotation'].includes(t));
  assert.ok(tipos.length >= 37);
  for (const itemType of tipos) {
    assert.ok(Zotero.Schema.CSL_TYPE_MAPPINGS[itemType], `${itemType} está en el esquema`);
    const csl = elementoACslJson({ itemType, title: `Una obra inventada (${itemType})`, date: '2024' }, AHORA);
    assert.equal(csl?.title, `Una obra inventada (${itemType})`, itemType);
  }
  // Los que se perdían, y el programa que llegaba como libro
  for (const [zotero, csl] of [['preprint', 'article'], ['dataset', 'dataset'], ['standard', 'standard'], ['computerProgram', 'software']]) {
    assert.equal(elementoACslJson({ itemType: zotero, title: 'Algo' }, AHORA).type, csl);
  }
});

test('los ejemplos de todos los traductores: ninguna referencia se pierde ni sale vacía', async () => {
  const carpeta = path.join(VENDOR, 'translators');
  let cuantas = 0;
  const perdidas = [];
  for (const nombre of (await readdir(carpeta)).filter((n) => n.endsWith('.js'))) {
    const codigo = await readFile(path.join(carpeta, nombre), 'utf8');
    const casos = /\/\*\* BEGIN TEST CASES \*\*\/\s*var testCases = ([\s\S]*?);?\s*\/\*\* END TEST CASES \*\*\//.exec(codigo);
    if (!casos) continue;
    let ejemplos;
    try {
      ejemplos = JSON.parse(casos[1]);
    } catch {
      continue; // Un traductor con los ejemplos a medio escribir
    }
    for (const elemento of ejemplos.flatMap((c) => (Array.isArray(c.items) ? c.items : []))) {
      if (!elemento?.itemType || ['note', 'attachment'].includes(elemento.itemType)) continue;
      // Sin título, autores, dirección ni DOI no hay nada que mandar
      if (!elemento.title && !elemento.creators?.length && !elemento.url && !elemento.DOI) continue;
      cuantas += 1;
      const [csl] = aCslJson([elemento], AHORA);
      if (!csl?.type || (elemento.title && !csl.title)) perdidas.push(`${nombre}: ${elemento.itemType} «${elemento.title}»`);
    }
  }
  assert.ok(cuantas > 2500, `solo se leyeron ${cuantas} ejemplos`);
  assert.deepEqual(perdidas, []);
});
