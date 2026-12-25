/*
 * Ranvier (Mielina). Copyright © 2026 Mario Esperanza.
 * Software libre: puedes redistribuirlo o modificarlo con la licencia GNU Affero General Public License, versión 3 o
 * (a tu elección) cualquier versión posterior, publicada por la Free Software Foundation. Se distribuye SIN NINGUNA
 * GARANTÍA. Mira el archivo LICENSE.
 */

/**
 * Los elementos que dan los traductores de Zotero, en CSL-JSON (el formato público de Citation Style Language, que es
 * el que recibe Mielina: `docs/contrato-del-recolector.md`). La conversión es la de Zotero
 * (`Zotero.Utilities.Item.itemToCSLJSON`); aquí solo se dejan fuera las notas y los adjuntos, y lo vacío, y se dice en
 * `genre` lo que CSL no distingue por su tipo.
 *
 * Una referencia nunca se pierde en silencio (1.0.1): hasta la 1.0.0, una de un tipo que el esquema no conocía, o que
 * hacía fallar la conversión, desaparecía, y la ventana decía «No encontré una referencia» (pasaba con los preprints).
 *
 * Corre en el marco aislado, después de traducir. Es un script clásico que deja `RanvierCsl` en `globalThis`; las
 * pruebas lo importan como módulo, con el mismo entorno de Zotero.
 */
(() => {
  /** Lo que un traductor puede dar y no es una referencia. */
  const NO_SON_REFERENCIAS = new Set(['note', 'attachment', 'annotation']);

  /** El tipo de lo que el esquema no conoce: un documento, sin decir de qué clase. */
  const TIPO_GENERAL = 'document';

  /**
   * En CSL, un video es `motion_picture`, como una película, y un pódcast y un programa de radio son `broadcast`, como uno
   * de televisión. Cuál es se dice en `genre` («la clase de la obra»), si el traductor no puso otra cosa.
   */
  const GENEROS = { videoRecording: 'video', podcast: 'podcast', radioBroadcast: 'radio' };

  /** Sin lo vacío: `undefined`, `null`, textos en blanco, listas vacías y fechas sin nada. */
  function sinVacios(objeto) {
    const limpio = {};
    for (const [clave, valor] of Object.entries(objeto)) {
      if (valor === undefined || valor === null) continue;
      if (typeof valor === 'string' && !valor.trim()) continue;
      if (Array.isArray(valor) && valor.length === 0) continue;
      if (typeof valor === 'object' && !Array.isArray(valor) && !valor['date-parts'] && valor.literal !== undefined
        && !String(valor.literal).trim()) continue;
      limpio[clave] = valor;
    }
    return limpio;
  }

  /**
   * La fecha de consulta: algunos traductores ponen 'CURRENT_TIMESTAMP', que la aplicación de Zotero cambia por la
   * hora al guardar. Aquí se cambia por la hora de la lectura (en ISO 8601, como la pone Zotero).
   */
  function conFechaDeConsulta(elemento, ahora) {
    if (elemento.accessDate !== 'CURRENT_TIMESTAMP') return elemento;
    return { ...elemento, accessDate: Zotero.Date.dateToISO(ahora) };
  }

  /** Con los números como texto: algunos traductores dan el año como número (2022), y la conversión espera texto. */
  function conNumerosComoTexto(elemento) {
    const limpio = { ...elemento };
    for (const [campo, valor] of Object.entries(limpio)) {
      if (typeof valor === 'number') limpio[campo] = String(valor);
    }
    return limpio;
  }

  function convertir(elemento) {
    const csl = Zotero.Utilities.Item.itemToCSLJSON(elemento);
    // `id` es la dirección del elemento en una biblioteca de Zotero: aquí no la hay
    delete csl.id;
    const genero = Object.hasOwn(GENEROS, elemento.itemType) ? GENEROS[elemento.itemType] : null;
    if (genero && !csl.genre) csl.genre = genero;
    return sinVacios(csl);
  }

  /** Lo indispensable de un elemento que la conversión no aceptó entero: su título, sus autores y dónde está. */
  function convertirLoIndispensable({ itemType, title, creators, url, DOI, accessDate }) {
    try {
      return convertir({ itemType, title, creators, url, DOI, accessDate });
    } catch {
      return sinVacios({ type: 'document', title: String(title ?? ''), URL: typeof url === 'string' ? url : '' });
    }
  }

  /**
   * Un elemento de Zotero en CSL-JSON, o null si no es una referencia (una nota, un adjunto) o no dice nada.
   * @param {object} elemento Como lo da un traductor: `{ itemType, title, creators, date, … }`.
   * @param {Date} [ahora] La hora de la lectura.
   */
  function elementoACslJson(elemento, ahora = new Date()) {
    if (!elemento || typeof elemento !== 'object' || NO_SON_REFERENCIAS.has(elemento.itemType)) return null;
    const conocido = Object.hasOwn(Zotero.Schema.CSL_TYPE_MAPPINGS, String(elemento.itemType));
    if (!conocido) Zotero.debug(`Ranvier: el tipo «${elemento.itemType}» no está en el esquema; va como documento`);
    const itemType = conocido ? elemento.itemType : TIPO_GENERAL;
    const listo = conFechaDeConsulta(conNumerosComoTexto({ ...elemento, itemType }), ahora);
    let csl;
    try {
      csl = convertir(listo);
    } catch (e) {
      Zotero.debug(`Ranvier: un elemento no se pudo convertir entero (${e}); va con lo indispensable`);
      csl = convertirLoIndispensable(listo);
    }
    return csl.title || csl.author || csl.URL || csl.DOI ? csl : null;
  }

  /** Los elementos de una traducción, en CSL-JSON: solo las referencias, en el mismo orden. */
  function aCslJson(elementos, ahora = new Date()) {
    return (elementos || []).map((elemento) => elementoACslJson(elemento, ahora)).filter(Boolean);
  }

  globalThis.RanvierCsl = Object.freeze({ aCslJson, elementoACslJson });
})();
