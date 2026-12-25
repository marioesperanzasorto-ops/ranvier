/*
 * Ranvier (Mielina). Copyright © 2026 Mario Esperanza.
 * Software libre: puedes redistribuirlo o modificarlo con la licencia GNU Affero General Public License, versión 3 o
 * (a tu elección) cualquier versión posterior, publicada por la Free Software Foundation. Se distribuye SIN NINGUNA
 * GARANTÍA. Mira el archivo LICENSE.
 */

/**
 * La entrega a Mielina (`docs/contrato-del-recolector.md`). Se enfoca una pestaña de la biblioteca que ya esté abierta
 * (con el puente vivo: `contenido/puenteMielina.js`) o se abre una nueva. La respuesta se muestra en la insignia del botón.
 *
 * Los envíos esperan en una fila, en la sesión del navegador (`chrome.storage.session`, que se borra al cerrarlo), hasta
 * que Mielina responde. Los recibe la primera biblioteca que esté lista, aunque no sea la que se abrió para ellos: el
 * estudiante puede tener que entrar con su cuenta, cerrar esa pestaña o mandar otra referencia mientras tanto (hasta la
 * 1.0.0 había lugar para uno solo, atado a su pestaña, y la segunda referencia se perdía).
 */

import '../comun/contrato.js';
import { MIELINA, MIELINAS } from '../comun/config.js';
import { ponerInsignia } from './insignia.js';

const CLAVE = 'envios';
/** Lo que espera un envío a que Mielina lo reciba: da tiempo a crear la cuenta y elegir un plan. */
const VIGENCIA = 60 * 60e3;

const C = globalThis.RanvierContrato;

/** Las direcciones de la biblioteca de Mielina, como patrones de `chrome.tabs.query` (los mismos del manifiesto). */
export function patronesDeLaBiblioteca(mielinas = MIELINAS) {
  return mielinas.map((origen) => `${origen}${C.RUTA_DE_LA_BIBLIOTECA}*`);
}

/** Los cambios de la fila van de uno en uno: dos clics seguidos no se pisan. */
let turno = Promise.resolve();

/** Cambia la fila: `cambio` recibe los envíos vigentes, los modifica y devuelve lo que haga falta. */
function enLaFila(cambio) {
  const resultado = turno.then(async () => {
    const guardados = (await chrome.storage.session.get(CLAVE))[CLAVE] || [];
    const envios = guardados.filter((e) => Date.now() - e.creado <= VIGENCIA);
    const devuelto = await cambio(envios);
    await chrome.storage.session.set({ [CLAVE]: envios });
    return devuelto;
  });
  turno = resultado.catch(() => {});
  return resultado;
}

const actualizar = (id, datos) => enLaFila((envios) => {
  const suyo = envios.find((e) => e.envio.id === id);
  if (suyo) Object.assign(suyo, datos);
});

async function enfocar(pestana) {
  await chrome.tabs.update(pestana.id, { active: true });
  await chrome.windows.update(pestana.windowId, { focused: true }).catch(() => {});
}

/** Si la pestaña que recibió un envío sigue en la biblioteca. */
async function sigueEnLaBiblioteca(pestanaId) {
  const pestana = await chrome.tabs.get(pestanaId).catch(() => null);
  return MIELINAS.some((origen) => String(pestana?.url || '').startsWith(`${origen}${C.RUTA_DE_LA_BIBLIOTECA}`));
}

/**
 * Entrega las referencias a Mielina.
 * @param {{ referencias: object[], pagina?: string, pestanaOrigen?: number }} datos
 * @returns {Promise<{ pestana: number, nueva: boolean, lista: boolean }>} `lista`: si la biblioteca ya las está mostrando.
 */
export async function entregar({ referencias, pagina, pestanaOrigen }) {
  const revision = C.revisarEnvio(referencias, pagina);
  if (!revision.ok) {
    const error = new Error('El envío no cabe en el contrato con Mielina');
    error.codigo = revision.motivo;
    throw error;
  }
  const envio = { id: crypto.randomUUID(), referencias, pagina: C.paginaValida(pagina) };
  await enLaFila((envios) => {
    envios.push({ envio, pestana: null, entregado: false, mostrado: false, pestanaOrigen: pestanaOrigen ?? null, creado: Date.now() });
  });

  // 1. Una pestaña de la biblioteca ya abierta: primero la de la misma ventana, después la usada más reciente
  let ventanaDeOrigen = null;
  if (pestanaOrigen != null) ventanaDeOrigen = (await chrome.tabs.get(pestanaOrigen).catch(() => null))?.windowId ?? null;
  const abiertas = await chrome.tabs.query({ url: patronesDeLaBiblioteca() });
  abiertas.sort((a, b) => (b.windowId === ventanaDeOrigen) - (a.windowId === ventanaDeOrigen) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
  for (const pestana of abiertas.filter((p) => !p.discarded)) {
    let respuesta = null;
    try {
      respuesta = await chrome.tabs.sendMessage(pestana.id, { tipo: 'ranvier/entregar', envio }, { frameId: 0 });
    } catch {
      // Sin puente: la pestaña se abrió antes de instalar (o actualizar) Ranvier
    }
    if (respuesta?.recibido) {
      const lista = Boolean(respuesta.vistaLista);
      await actualizar(envio.id, { pestana: pestana.id, entregado: lista });
      await enfocar(pestana);
      return { pestana: pestana.id, nueva: false, lista };
    }
  }

  // 2. Una que el navegador descargó para ahorrar memoria: al enfocarla se carga otra vez, y pide el envío
  const dormida = abiertas.find((p) => p.discarded);
  if (dormida) {
    await actualizar(envio.id, { pestana: dormida.id });
    await enfocar(dormida);
    return { pestana: dormida.id, nueva: false, lista: false };
  }

  // 3. Una pestaña nueva, que pide el envío cuando está lista
  const nueva = await chrome.tabs.create({ url: `${MIELINA}${C.RUTA_DE_LA_BIBLIOTECA}`, active: true });
  await enLaFila((envios) => {
    const suyo = envios.find((e) => e.envio.id === envio.id);
    if (suyo && suyo.pestana === null) suyo.pestana = nueva.id;
  });
  await chrome.windows.update(nueva.windowId, { focused: true }).catch(() => {});
  return { pestana: nueva.id, nueva: true, lista: false };
}

/** La página de Mielina ya tiene este envío delante del estudiante. */
export const marcarMostrado = (id) => actualizar(id, { mostrado: true });

/**
 * Una biblioteca avisó que está lista y pide lo que haya: los envíos que ya eran suyos y los que nadie ha mostrado. Desde
 * ese momento son de ella. Uno que el estudiante ya vio, y cerró su pestaña sin contestar, no vuelve a salir.
 * @returns {Promise<object[]>}
 */
export function enviosParaPestana(pestanaId) {
  return enLaFila(async (envios) => {
    const suyos = [];
    for (const e of [...envios]) {
      if (e.pestana !== pestanaId && e.entregado) {
        if (await sigueEnLaBiblioteca(e.pestana)) continue;
        if (e.mostrado) {
          envios.splice(envios.indexOf(e), 1);
          continue;
        }
      }
      e.pestana = pestanaId;
      e.entregado = true;
      suyos.push(e.envio);
    }
    return suyos;
  });
}

/** El texto de la insignia y su descripción, según lo que respondió Mielina. */
export function insigniaDelResultado(resultado) {
  if (resultado.cancelado) {
    return { texto: '–', titulo: 'Mielina no guardó nada: se canceló.', exito: false };
  }
  const { guardadas, yaEstaban, omitidas } = resultado;
  const partes = [`Mielina guardó ${guardadas} ${guardadas === 1 ? 'referencia' : 'referencias'}`];
  if (yaEstaban) partes.push(`${yaEstaban} ya ${yaEstaban === 1 ? 'estaba' : 'estaban'}`);
  if (omitidas) partes.push(`${omitidas} no se ${omitidas === 1 ? 'pudo' : 'pudieron'} guardar`);
  return {
    texto: guardadas ? String(Math.min(guardadas, 999)) : '0',
    titulo: `${partes.join('; ')}.`,
    exito: guardadas > 0,
  };
}

/**
 * Mielina respondió (`mielina/recibidas`, por el puente). El envío sale de la fila y la respuesta se muestra en la
 * insignia, en la pestaña de Mielina y en la de la página que se leyó.
 * @returns {Promise<object|null>} La respuesta, si era la de un envío que esperaba.
 */
export async function alResponderMielina({ id, resultado }, pestanaDeMielina) {
  const limpio = C.leerRecibidas({ tipo: 'mielina/recibidas', version: C.VERSION, ...resultado });
  if (!limpio) return null;
  const suyo = await enLaFila((envios) => {
    const i = envios.findIndex((e) => e.envio.id === id);
    return i < 0 ? null : envios.splice(i, 1)[0];
  });
  if (!suyo) return null;
  const pestanas = [pestanaDeMielina, suyo.pestanaOrigen].filter((p) => Number.isInteger(p));
  await ponerInsignia([...new Set(pestanas)], insigniaDelResultado(limpio));
  return limpio;
}
