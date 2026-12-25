/*
 * Ranvier (Mielina). Copyright © 2026 Mario Esperanza.
 * Software libre: puedes redistribuirlo o modificarlo con la licencia GNU Affero General Public License, versión 3 o
 * (a tu elección) cualquier versión posterior, publicada por la Free Software Foundation. Se distribuye SIN NINGUNA
 * GARANTÍA. Mira el archivo LICENSE.
 */

/**
 * El puente en la biblioteca de Mielina (`/biblioteca`; el manifiesto lo pone solo ahí). Sigue el contrato
 * (`comun/contrato.js`): espera que la página avise que está lista (`mielina/lista`), le pide al fondo de la extensión
 * los envíos que haya, se los manda (`mielina/referencias`, en la misma ventana y al mismo origen) y le pasa la respuesta
 * (`mielina/recibidas`). No lee nada más de la página.
 *
 * Los envíos van de uno en uno (1.0.1): el siguiente espera a que Mielina responda el anterior, porque sus mensajes no
 * dicen a cuál responden. Hasta la 1.0.0 había lugar para uno solo, y el segundo borraba al primero.
 */
(() => {
  const C = globalThis.RanvierContrato;
  /** Si la página ya avisó que está lista: antes (sin haber entrado, o cargando) no recibe nada. */
  let vistaLista = false;
  /** Los envíos que esperan su turno: `{ id, referencias, pagina }`. */
  const fila = [];
  /** El que se le mandó a la página y todavía no responde. */
  let enCurso = null;

  function alFondo(mensaje) {
    try {
      return chrome.runtime.sendMessage(mensaje).catch(() => null);
    } catch {
      // La extensión se actualizó o se quitó: este puente ya no sirve
      return Promise.resolve(null);
    }
  }

  function mandarElSiguiente() {
    if (!vistaLista || enCurso || !fila.length) return;
    enCurso = fila.shift();
    alFondo({ tipo: 'ranvier/mostrado', id: enCurso.id });
    window.postMessage(C.mensajeDeReferencias(enCurso.referencias, enCurso.pagina), window.location.origin);
  }

  function poner(envio) {
    if (!envio?.id || enCurso?.id === envio.id || fila.some((e) => e.id === envio.id)) return;
    fila.push(envio);
  }

  window.addEventListener('message', (evento) => {
    if (evento.source !== window || evento.origin !== window.location.origin) return;
    if (C.esLista(evento.data)) {
      vistaLista = true;
      // Si la página vuelve a avisar (por ejemplo, después de entrar otra vez), lo que no respondió se manda de nuevo
      if (enCurso) fila.unshift(enCurso);
      enCurso = null;
      mandarElSiguiente();
      alFondo({ tipo: 'ranvier/pedirEnvios' }).then((respuesta) => {
        for (const envio of respuesta?.envios || []) poner(envio);
        mandarElSiguiente();
      });
      return;
    }
    const resultado = C.leerRecibidas(evento.data);
    if (!resultado || !enCurso) return;
    alFondo({ tipo: 'ranvier/recibidas', id: enCurso.id, resultado });
    enCurso = null;
    mandarElSiguiente();
  });

  chrome.runtime.onMessage.addListener((mensaje, remitente, responder) => {
    if (remitente.id !== chrome.runtime.id || mensaje?.tipo !== 'ranvier/entregar' || !mensaje.envio) return false;
    // Si la página no está lista, el envío se queda en el fondo: se pide cuando lo esté
    if (vistaLista) {
      poner(mensaje.envio);
      mandarElSiguiente();
    }
    responder({ recibido: true, vistaLista });
    return false;
  });
})();
