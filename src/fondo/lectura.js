/*
 * Ranvier (Mielina). Copyright © 2026 Mario Esperanza.
 * Software libre: puedes redistribuirlo o modificarlo con la licencia GNU Affero General Public License, versión 3 o
 * (a tu elección) cualquier versión posterior, publicada por la Free Software Foundation. Se distribuye SIN NINGUNA
 * GARANTÍA. Mira el archivo LICENSE.
 */

/**
 * Leer una página: se pone `contenido/leerPagina.js` en la pestaña (solo después del clic: `activeTab`), se detectan
 * los traductores que le sirven y se traduce en el documento fuera de pantalla. El resultado son las referencias en
 * CSL-JSON. La ventana del botón (`ventana/`) sigue cada paso y, si la página es una lista, el estudiante elige ahí.
 *
 * Se lee al momento; si no salió nada, o salió a medias con la página todavía cargando, se espera y se lee otra vez
 * (1.0.1): hay páginas, como las de YouTube, que se arman después de abrirse.
 */

import { esMielina } from '../comun/config.js';
import { pedirAFueraDePantalla } from './fueraDePantalla.js';

/** Las lecturas de una página, como mucho. */
const LECTURAS = 3;
/** Lo que se espera, como mucho, a que la página termine de cargar. */
const TIEMPO_DE_CARGA = 10e3;
/** Lo que se espera entre una lectura y la siguiente. */
const PAUSA = 1200;
/** Lo que tarda, como mucho, una traducción, sin contar lo que el estudiante tarda en elegir. */
const TIEMPO_DE_TRADUCCION = 60e3;

/** Las traducciones en curso: id → `{ pestanaId, urlDelDocumento, faltaPermiso, elegir, … }`. */
export const operaciones = new Map();

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

/** Un error que se sabe explicar (`comun/errores.js`): `codigo` es 'noSePuedeLeer', 'sinReferencias'… */
export class ErrorDeRanvier extends Error {
  constructor(codigo, datos = {}) {
    super(codigo);
    this.codigo = codigo;
    Object.assign(this, datos);
  }
}

/** La página de la pestaña: su HTML, su dirección y con qué respondió el sitio. */
async function leerLaPagina(pestanaId) {
  let resultados;
  try {
    resultados = await chrome.scripting.executeScript({
      target: { tabId: pestanaId },
      files: ['comun/pedir.js', 'contenido/leerPagina.js'],
    });
  } catch {
    // Una página del navegador, de la tienda de extensiones o un archivo local
    throw new ErrorDeRanvier('noSePuedeLeer');
  }
  const pagina = resultados?.[0]?.result;
  if (!pagina || pagina.error === 'vacia') throw new ErrorDeRanvier('noSePuedeLeer');
  if (pagina.error === 'muyGrande') throw new ErrorDeRanvier('paginaMuyGrande');
  if (!/^https?:/i.test(pagina.url)) throw new ErrorDeRanvier('noSePuedeLeer');
  if (esMielina(pagina.url)) throw new ErrorDeRanvier('esMielina');
  return { html: pagina.html, url: pagina.url, estado: pagina.estado || 0 };
}

const yaCargo = async (pestanaId) => (await chrome.tabs.get(pestanaId)).status === 'complete';

async function esperarACargar(pestanaId) {
  const fin = Date.now() + TIEMPO_DE_CARGA;
  while (Date.now() < fin && !(await yaCargo(pestanaId))) await pausa(200);
}

const hay = (valor) => (Array.isArray(valor) ? valor.length > 0 : Boolean(valor));

/** Si una referencia trae lo básico para citarla: el título, quién la hizo (en cualquier papel) y cuándo. */
export function estaCompleta(referencia) {
  const conPersonas = Object.values(referencia).some((v) => Array.isArray(v) && v.some((p) => p?.family || p?.literal));
  return hay(referencia.title) && hay(referencia.issued) && conPersonas;
}

/** Un límite de tiempo que se detiene mientras el estudiante elige. */
function crearLimite(ms) {
  let reloj = null;
  let vencer = null;
  const vencido = new Promise((_, rechazar) => {
    vencer = () => rechazar(new ErrorDeRanvier('tardoMucho'));
  });
  vencido.catch(() => {});
  const seguir = () => {
    clearTimeout(reloj);
    reloj = setTimeout(vencer, ms);
  };
  return { seguir, detener: () => clearTimeout(reloj), vigilar: (promesa) => Promise.race([promesa, vencido]) };
}

/** Una lectura: los traductores que sirven para el documento y lo que sacan. No lanza si un traductor falla. */
async function traducirPagina(pestanaId, documento, ventana) {
  const id = crypto.randomUUID();
  const limite = crearLimite(TIEMPO_DE_TRADUCCION);
  const operacion = { id, pestanaId, urlDelDocumento: documento.url, faltaPermiso: null, pregunto: false, nadaElegido: false };
  operacion.elegir = async (opciones) => {
    operacion.pregunto = true;
    limite.detener();
    try {
      const lista = Object.entries(opciones || {}).map(([clave, titulo]) => ({ clave, titulo: String(titulo ?? '') }));
      const elegidas = {};
      for (const clave of (await ventana.elegir(lista)) || []) {
        if (Object.hasOwn(opciones, clave)) elegidas[clave] = opciones[clave];
      }
      if (!Object.keys(elegidas).length) operacion.nadaElegido = true;
      return elegidas;
    } finally {
      limite.seguir();
    }
  };
  operaciones.set(id, operacion);

  let referencias = [];
  let fallo = null;
  try {
    ventana.avisar('buscando');
    const traductores = await pedirAFueraDePantalla('detectar', { operacion: id, documento });
    if (traductores?.length) {
      ventana.avisar('traduciendo');
      limite.seguir();
      ({ referencias } = await limite.vigilar(pedirAFueraDePantalla('traducir', { operacion: id, documento, traductores })));
    }
  } catch (e) {
    fallo = e;
    if (e?.codigo === 'tardoMucho') pedirAFueraDePantalla('cancelar', { operacion: id }).catch(() => {});
  } finally {
    limite.detener();
    operaciones.delete(id);
  }
  const { faltaPermiso, pregunto, nadaElegido } = operacion;
  return { referencias, fallo, faltaPermiso, pregunto, nadaElegido };
}

/** Lo que se hace con el resultado: las referencias que se mandan, o el error que se explica. */
export function resolverLectura({ referencias, fallo, faltaPermiso, nadaElegido }, { url, estado }) {
  if (nadaElegido && !referencias.length) throw new ErrorDeRanvier('ningunaElegida');
  // «Página no encontrada» también tiene título y dirección: solo eso no es una referencia
  const soloLaPagina = referencias.every((r) => r.type === 'webpage' && !estaCompleta(r));
  if (estado >= 400 && soloLaPagina) throw new ErrorDeRanvier('paginaDeError', { estado });
  // Un traductor quiso leer otro sitio y no hay permiso. Si otro traductor sacó la referencia completa de la misma
  // página, basta con esa; una página web sin más, no: seguramente era un artículo
  const sirven = referencias.length > 0 && referencias.every((r) => r.type !== 'webpage' && estaCompleta(r));
  if (faltaPermiso && !sirven) throw new ErrorDeRanvier('faltaPermiso', { sitio: faltaPermiso, referencias, pagina: url });
  if (referencias.length) return { referencias, pagina: url };
  if (fallo?.codigo === 'tardoMucho') throw fallo;
  if (fallo) throw new ErrorDeRanvier('falloAlTraducir', { detalle: String(fallo.message || fallo) });
  throw new ErrorDeRanvier('sinReferencias');
}

/**
 * Lee la pestaña y devuelve sus referencias.
 * @param {number} pestanaId
 * @param {{ avisar: (estado: string) => void, elegir: (opciones: object[]) => Promise<string[]|null> }} ventana
 * @returns {Promise<{ referencias: object[], pagina: string }>}
 */
export async function leerPestana(pestanaId, ventana) {
  let documento = null;
  let resultado = null;
  for (let lectura = 1; lectura <= LECTURAS; lectura++) {
    if (lectura === 1) {
      ventana.avisar('leyendo');
    } else {
      ventana.avisar('cargando');
      await esperarACargar(pestanaId);
      await pausa(PAUSA);
    }
    const cargada = await yaCargo(pestanaId);
    const nuevo = await leerLaPagina(pestanaId);
    if (nuevo.html === documento?.html) break; // No cambió nada: leerla otra vez daría lo mismo
    documento = nuevo;
    resultado = await traducirPagina(pestanaId, documento, ventana);
    const { referencias, fallo, faltaPermiso, pregunto } = resultado;
    if (pregunto || faltaPermiso || fallo?.codigo === 'tardoMucho') break;
    if (referencias.length && (cargada || referencias.every(estaCompleta))) break;
  }
  return resolverLectura(resultado, documento);
}
