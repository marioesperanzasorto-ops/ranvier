/*
 * Ranvier (Mielina). Copyright © 2026 Mario Esperanza.
 * Software libre: puedes redistribuirlo o modificarlo con la licencia GNU Affero General Public License, versión 3 o
 * (a tu elección) cualquier versión posterior, publicada por la Free Software Foundation. Se distribuye SIN NINGUNA
 * GARANTÍA. Mira el archivo LICENSE.
 */

/**
 * La insignia del botón: lo que Ranvier dice sin abrir una ventana («…» mientras lee, «1» si Mielina guardó una, «!» si
 * algo falló), con su explicación al poner el ratón encima.
 */

/** Lo que dura. Menos de los 30 segundos con que el navegador duerme el fondo: con más, se quedaba puesta. */
const DURACION = 25e3;

/** La última insignia de cada pestaña, para que el reloj de una no quite otra más nueva. */
const puestas = new Map();

/** Los cambios van en orden: quitar una que todavía se está poniendo no la deja a medias. */
let turno = Promise.resolve();
function enOrden(cambio) {
  turno = turno.then(cambio, cambio);
  return turno;
}

const tituloNormal = () => chrome.runtime.getManifest().action.default_title;

/**
 * @param {number[]} pestanas
 * @param {{ texto: string, titulo: string, exito?: boolean, queda?: boolean }} insignia `queda`: hasta que se quite.
 */
export function ponerInsignia(pestanas, { texto, titulo, exito = false, queda = false }) {
  const marca = Symbol(texto);
  for (const tabId of pestanas) puestas.set(tabId, marca);
  if (!queda) {
    const reloj = setTimeout(() => quitarInsignia(pestanas.filter((tabId) => puestas.get(tabId) === marca)), DURACION);
    reloj.unref?.(); // En las pruebas, con Node, el reloj no debe detener la salida
  }
  return enOrden(async () => {
    for (const tabId of pestanas) {
      // La pestaña puede haberse cerrado
      await chrome.action.setBadgeBackgroundColor({ tabId, color: exito ? '#F0BC5E' : '#A39887' }).catch(() => {});
      await chrome.action.setBadgeTextColor({ tabId, color: '#1E160A' }).catch(() => {});
      await chrome.action.setBadgeText({ tabId, text: texto }).catch(() => {});
      await chrome.action.setTitle({ tabId, title: `${titulo} ${tituloNormal()}.` }).catch(() => {});
    }
  });
}

export function quitarInsignia(pestanas) {
  for (const tabId of pestanas) puestas.delete(tabId);
  return enOrden(async () => {
    for (const tabId of pestanas) {
      await chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
      await chrome.action.setTitle({ tabId, title: tituloNormal() }).catch(() => {});
    }
  });
}
