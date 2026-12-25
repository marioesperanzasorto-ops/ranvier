/*
 * Ranvier (Mielina). Copyright © 2026 Mario Esperanza.
 * Software libre: puedes redistribuirlo o modificarlo con la licencia GNU Affero General Public License, versión 3 o
 * (a tu elección) cualquier versión posterior, publicada por la Free Software Foundation. Se distribuye SIN NINGUNA
 * GARANTÍA. Mira el archivo LICENSE.
 */

/**
 * El fondo de la extensión (service worker). Atiende:
 * - la ventana del botón (`ventana/`), por un puerto: leer la pestaña, elegir de una lista y mandar a Mielina;
 * - el documento fuera de pantalla: las peticiones HTTP de los traductores y la pregunta de qué referencias elegir;
 * - el puente en la biblioteca de Mielina: pedir los envíos y pasar la respuesta.
 *
 * El trabajo es del fondo, y la ventana solo lo muestra (1.0.1): el navegador la cierra con cualquier clic fuera de ella
 * o al preguntar por un permiso, y hasta la 1.0.0 ahí se detenía todo, sin decir nada. Ahora sigue, y el botón lo dice.
 */

import '../comun/contrato.js';
import { explicarError } from '../comun/errores.js';
import { leerPestana, operaciones, ErrorDeRanvier } from './lectura.js';
import { pedirParaTraductor } from './http.js';
import { entregar, enviosParaPestana, marcarMostrado, alResponderMielina } from './entrega.js';
import { ponerInsignia, quitarInsignia } from './insignia.js';

const C = globalThis.RanvierContrato;

/** Lo que se espera a que el estudiante dé el permiso para seguir solo. */
const ESPERA_DEL_PERMISO = 5 * 60e3;

/** Los trabajos en curso: uno por página (la pestaña y su dirección). */
const trabajos = new Map();
const claveDe = (pestana, url) => `${pestana} ${String(url || '').split('#')[0]}`;

/** Los datos de un error para la ventana. */
function errorParaLaVentana(e) {
  if (e instanceof ErrorDeRanvier) {
    const { codigo, sitio, estado, referencias, pagina, detalle } = e;
    return { tipo: 'error', codigo, sitio, estado, referencias, pagina, detalle };
  }
  if (e?.codigo) return { tipo: 'error', codigo: e.codigo };
  return { tipo: 'error', codigo: 'falloAlTraducir', detalle: String(e?.message || e) };
}

/** Un trabajo: leer una página y mandar sus referencias. `puerto` es la ventana que lo está mostrando, si hay. */
class Trabajo {
  constructor(clave, pestana, url) {
    Object.assign(this, { clave, pestana, url, puerto: null, ultimo: null, responderEleccion: null, terminado: false });
  }

  decir(mensaje) {
    this.ultimo = mensaje;
    this.puerto?.postMessage(mensaje);
  }

  /** La ventana que se abre a mitad del trabajo lo muestra como va. */
  mostrarEn(puerto) {
    this.puerto = puerto;
    quitarInsignia([this.pestana]);
    if (this.ultimo) puerto.postMessage(this.ultimo);
  }

  /** La ventana se cerró. Si el estudiante estaba eligiendo, no eligió nada; si no, el trabajo sigue. */
  soltar(puerto) {
    if (this.puerto !== puerto) return;
    this.puerto = null;
    if (this.terminado) return;
    if (this.responderEleccion) this.elegidas(null);
    else ponerInsignia([this.pestana], { texto: '…', titulo: 'Ranvier sigue leyendo esta página.', queda: true });
  }

  elegir(opciones) {
    if (!this.puerto) return Promise.resolve(null);
    return new Promise((resolver) => {
      this.responderEleccion = resolver;
      this.decir({ tipo: 'elegir', opciones, maximo: C.MAX_REFERENCIAS });
    });
  }

  elegidas(claves) {
    const responder = this.responderEleccion;
    this.responderEleccion = null;
    responder?.(claves);
  }

  /** `sacar` da las referencias: leyendo la página, o las que ya se habían encontrado. */
  async hacer(sacar) {
    trabajos.set(this.clave, this);
    try {
      const { referencias, pagina } = await sacar(this);
      this.decir({ tipo: 'estado', estado: 'abriendoMielina', cuantas: referencias.length });
      const { nueva, lista } = await entregar({ referencias, pagina, pestanaOrigen: this.pestana });
      this.decir({ tipo: 'enviado', cuantas: referencias.length, nueva, lista });
      if (!this.puerto) await quitarInsignia([this.pestana]);
    } catch (e) {
      const error = errorParaLaVentana(e);
      if (error.codigo === 'faltaPermiso') await esperarPermiso(this);
      const teniaVentana = Boolean(this.puerto);
      this.decir(error);
      if (!teniaVentana) await this.avisarEnElBoton(error);
    } finally {
      this.terminado = true;
      if (trabajos.get(this.clave) === this) trabajos.delete(this.clave);
    }
  }

  /** Sin ventana que lo muestre, el error va en el botón. Cerrar la ventana sin elegir no es un error. */
  async avisarEnElBoton(error) {
    if (error.codigo === 'ningunaElegida') return quitarInsignia([this.pestana]);
    const { titulo, texto } = explicarError(error);
    return ponerInsignia([this.pestana], { texto: '!', titulo: `${titulo}. ${texto}` });
  }
}

/** Lee una página, si no se está leyendo ya. */
function empezarALeer(pestana, url, puerto = null) {
  const clave = claveDe(pestana, url);
  const enCurso = trabajos.get(clave);
  if (enCurso) {
    if (puerto) enCurso.mostrarEn(puerto);
    return enCurso;
  }
  chrome.storage.session.remove('esperaPermiso').catch(() => {});
  const trabajo = new Trabajo(clave, pestana, url);
  if (puerto) trabajo.mostrarEn(puerto);
  trabajo.hacer((t) => leerPestana(pestana, {
    avisar: (estado) => t.decir({ tipo: 'estado', estado }),
    elegir: (opciones) => t.elegir(opciones),
  }));
  return trabajo;
}

// ---------------------------------------------------------------------------------------------------------------------
// El permiso de sitios: al darlo se sigue solo, aunque la pregunta del navegador haya cerrado la ventana
// ---------------------------------------------------------------------------------------------------------------------

function esperarPermiso({ pestana, url }) {
  return chrome.storage.session.set({ esperaPermiso: { pestana, url, cuando: Date.now() } });
}

chrome.permissions.onAdded.addListener(async () => {
  const { esperaPermiso } = await chrome.storage.session.get('esperaPermiso');
  if (!esperaPermiso || Date.now() - esperaPermiso.cuando > ESPERA_DEL_PERMISO) return;
  await chrome.storage.session.remove('esperaPermiso');
  empezarALeer(esperaPermiso.pestana, esperaPermiso.url);
});

// ---------------------------------------------------------------------------------------------------------------------
// La ventana del botón
// ---------------------------------------------------------------------------------------------------------------------

function atenderVentana(puerto) {
  let trabajo = null;
  puerto.onDisconnect.addListener(() => trabajo?.soltar(puerto));
  puerto.onMessage.addListener((mensaje) => {
    if (mensaje?.tipo === 'elegidas') {
      trabajo?.elegidas(Array.isArray(mensaje.claves) ? mensaje.claves.slice(0, C.MAX_REFERENCIAS) : null);
      return;
    }
    if (!Number.isInteger(mensaje?.pestana)) return;
    if (mensaje.tipo === 'leer') {
      trabajo = empezarALeer(mensaje.pestana, mensaje.url, puerto);
    } else if (mensaje.tipo === 'mandar') {
      // Lo que se encontró aunque faltó el permiso: el estudiante decidió mandarlo así
      trabajo = new Trabajo(claveDe(mensaje.pestana, mensaje.url), mensaje.pestana, mensaje.url);
      trabajo.mostrarEn(puerto);
      trabajo.hacer(async () => ({ referencias: mensaje.referencias, pagina: mensaje.pagina }));
    }
  });
}

chrome.runtime.onConnect.addListener((puerto) => {
  const desdeLaVentana = puerto.sender?.id === chrome.runtime.id
    && String(puerto.sender?.url || '').startsWith(chrome.runtime.getURL('ventana/'));
  if (puerto.name === 'ventana' && desdeLaVentana) atenderVentana(puerto);
  else puerto.disconnect();
});

// ---------------------------------------------------------------------------------------------------------------------
// Los mensajes
// ---------------------------------------------------------------------------------------------------------------------

/** Lo que piden el documento fuera de pantalla y el puente de Mielina. */
async function atenderMensaje(mensaje, remitente) {
  if (mensaje.destino === 'fondo') {
    // Del documento fuera de pantalla (una página de la extensión, sin pestaña)
    if (remitente.tab || !String(remitente.url || '').startsWith(chrome.runtime.getURL('fueraDePantalla/'))) return undefined;
    if (mensaje.tipo === 'latido') return { resultado: true };
    const operacion = operaciones.get(mensaje.operacion);
    if (!operacion) return { error: { name: 'Error', message: 'La operación ya terminó' } };
    if (mensaje.tipo === 'http') return { resultado: await pedirParaTraductor(mensaje.peticion, operacion) };
    if (mensaje.tipo === 'elegir') return { resultado: await operacion.elegir(mensaje.opciones) };
    return undefined;
  }
  // Del puente, en una pestaña de la biblioteca de Mielina
  if (!remitente.tab || remitente.frameId !== 0) return undefined;
  if (mensaje.tipo === 'ranvier/pedirEnvios') return { envios: await enviosParaPestana(remitente.tab.id) };
  if (mensaje.tipo === 'ranvier/mostrado') return { ok: true, hecho: await marcarMostrado(mensaje.id) };
  if (mensaje.tipo === 'ranvier/recibidas') return { ok: !!(await alResponderMielina(mensaje, remitente.tab.id)) };
  return undefined;
}

chrome.runtime.onMessage.addListener((mensaje, remitente, responder) => {
  if (remitente.id !== chrome.runtime.id || !mensaje || typeof mensaje !== 'object') return false;
  if (mensaje.destino === 'fueraDePantalla') return false;
  atenderMensaje(mensaje, remitente).then(
    (respuesta) => responder(respuesta),
    (e) => responder({ error: { name: 'Error', message: String(e?.message || e) } }),
  );
  return true;
});
