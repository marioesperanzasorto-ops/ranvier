/*
 * Ranvier (Mielina). Copyright © 2026 Mario Esperanza. Licencia GNU AGPL 3.0 o posterior (LICENSE).
 */

/**
 * Los servidores de las pruebas de punta a punta:
 * - las páginas que se leen (`paginas/`), en http://127.0.0.1, con un servidor unAPI (`/unapi`) que da RIS;
 * - otro sitio (otro puerto) con el mismo unAPI pero sin CORS: para leerlo hace falta el permiso de sitios;
 * - una Mielina falsa en http://localhost (otro origen), con su `/biblioteca` (`paginas/mielina.html`).
 * Los datos son inventados.
 */

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PAGINAS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'paginas');

const RIS = [
  'TY  - BOOK',
  'AU  - Méndez, Laura',
  'TI  - Agua y comunidad en los valles altos',
  'PY  - 2019',
  'PB  - Editorial Ficticia',
  'CY  - Santa Ana',
  'ER  - ',
  '',
].join('\r\n');

/** Un conjunto de datos: su tipo no estaba en el esquema de Zotero de la 1.0.0, y se perdía. */
const RIS_DE_DATOS = RIS.replace('TY  - BOOK', 'TY  - DATA').replace('Agua y comunidad en los valles altos', 'Lluvias medidas a mano');

/** Los datos de un artículo, en `citation_*`, y una página que los trae al abrirse o los añade después de cargar. */
const CITA = { citation_title: 'Los caminos del agua', citation_author: 'Rivas, Tomás', citation_publication_date: '2023', citation_journal_title: 'Boletín Inventado de Ecología' };
const METAS = Object.entries(CITA).map(([n, c]) => `<meta name="${n}" content="${c}">`).join('');
const paginaDe = (cabeza, cuerpo = '') => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">${cabeza}</head><body>${cuerpo}</body></html>`;
const LENTA = paginaDe('', `<p>Cargando…</p><script>addEventListener('load', () => setTimeout(() => {
  for (const [name, content] of Object.entries(${JSON.stringify(CITA)})) document.head.append(Object.assign(document.createElement('meta'), { name, content }));
  document.title = 'Los caminos del agua';
}, 900));</script>`);

const FORMATOS = '<?xml version="1.0" encoding="UTF-8"?>\n<formats id="libro-7">'
  + '<format name="ris" type="application/x-research-info-systems" docs="http://www.refman.com/support/risformat_intro.asp"/>'
  + '</formats>';

/** La Mielina falsa: el mismo trato que `src/biblioteca/recolector/contrato.ts` de Mielina, según el contrato público. */
function codigoDeMielina(modo) {
  return `
const MODO = ${JSON.stringify(modo)};
window.recibidos = [];
const estado = document.getElementById('estado');
window.addEventListener('message', (evento) => {
  if (evento.source !== window || evento.origin !== window.location.origin) return;
  const datos = evento.data;
  if (!datos || typeof datos !== 'object' || datos.tipo !== 'mielina/referencias' || datos.version !== 1 || datos.formato !== 'csl-json') return;
  if (!Array.isArray(datos.referencias) || datos.referencias.length < 1 || datos.referencias.length > 200) return;
  if (JSON.stringify(datos).length > 5 * 1024 * 1024) return;
  window.recibidos.push(datos);
  estado.textContent = 'Recibidas: ' + datos.referencias.length;
  if (MODO === 'callar') return;
  const respuesta = MODO === 'cancelar'
    ? { tipo: 'mielina/recibidas', version: 1, cancelado: true }
    : { tipo: 'mielina/recibidas', version: 1, guardadas: datos.referencias.length, yaEstaban: 0, omitidas: 0 };
  // «a-mano»: el estudiante tarda en confirmar; la prueba llama a responder()
  if (MODO === 'a-mano') window.responder = () => window.postMessage(respuesta, window.location.origin);
  else setTimeout(() => window.postMessage(respuesta, window.location.origin), 50);
});
// Como Mielina: avisa que está lista cuando ya leyó la biblioteca, un momento después de cargar. Sin haber entrado, no
if (MODO !== 'sin-sesion') setTimeout(() => window.postMessage({ tipo: 'mielina/lista', version: 1 }, window.location.origin), 150);
`;
}

function escuchar(servidor, host) {
  return new Promise((resolver) => servidor.listen(0, host, () => resolver(servidor.address().port)));
}

function responderUnapi(url, respuesta, ris = RIS) {
  const conFormato = url.searchParams.get('format');
  respuesta.writeHead(200, { 'Content-Type': conFormato ? 'application/x-research-info-systems; charset=utf-8' : 'application/xml; charset=utf-8' });
  respuesta.end(conFormato ? ris : FORMATOS);
}

export async function iniciarServidores() {
  const estado = { modo: 'guardar', peticionesUnapi: [], peticionesDelOtroSitio: [] };

  // Otro sitio, sin CORS
  const otro = createServer((pedido, respuesta) => {
    const url = new URL(pedido.url, 'http://127.0.0.1');
    estado.peticionesDelOtroSitio.push(url.pathname + url.search);
    if (url.pathname === '/unapi') responderUnapi(url, respuesta);
    else respuesta.writeHead(404).end();
  });
  const puertoDelOtro = await escuchar(otro, '127.0.0.1');

  const paginas = createServer(async (pedido, respuesta) => {
    const url = new URL(pedido.url, 'http://127.0.0.1');
    if (url.pathname === '/unapi') {
      estado.peticionesUnapi.push({ url: url.search, cookie: pedido.headers.cookie || '' });
      responderUnapi(url, respuesta);
      return;
    }
    if (url.pathname === '/unapi-datos') {
      responderUnapi(url, respuesta, RIS_DE_DATOS);
      return;
    }
    // Las páginas que se arman aquí: el mismo unAPI en otro lado, una que carga despacio y una que no existe
    const otroSitio = `href="http://127.0.0.1:${puertoDelOtro}/unapi"`;
    const conUnapi = async (href, cabeza = '') => (await readFile(path.join(PAGINAS, 'unapi.html'), 'utf8')).replace('href="/unapi"', href).replace('<head>', `<head>${cabeza}`);
    const armadas = {
      '/unapi-de-otro-sitio.html': () => conUnapi(otroSitio),
      '/unapi-de-otro-sitio-con-cita.html': () => conUnapi(otroSitio, METAS),
      '/datos.html': () => conUnapi('href="/unapi-datos"'),
      '/lenta.html': () => LENTA,
      '/otro-articulo.html': () => paginaDe(METAS),
      '/no-existe.html': () => paginaDe('<title>Página no encontrada</title>', '<h1>404</h1>'),
    };
    if (Object.hasOwn(armadas, url.pathname)) {
      respuesta.writeHead(url.pathname === '/no-existe.html' ? 404 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
      respuesta.end(await armadas[url.pathname]());
      return;
    }
    const nombre = path.basename(url.pathname);
    if (!/^[\w-]+\.html$/.test(nombre) || nombre === 'mielina.html') {
      respuesta.writeHead(404).end();
      return;
    }
    try {
      const html = await readFile(path.join(PAGINAS, nombre));
      // Una cookie de sesión del sitio: las peticiones de los traductores a su mismo sitio deben llevarla
      respuesta.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'sesion=prueba; Path=/; SameSite=Lax' });
      respuesta.end(html);
    } catch {
      respuesta.writeHead(404).end();
    }
  });

  const mielina = createServer(async (pedido, respuesta) => {
    const url = new URL(pedido.url, 'http://localhost');
    if (url.pathname === '/biblioteca') {
      respuesta.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "script-src 'self'" });
      respuesta.end(await readFile(path.join(PAGINAS, 'mielina.html')));
    } else if (url.pathname === '/biblioteca.js') {
      respuesta.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      respuesta.end(codigoDeMielina(estado.modo));
    } else {
      respuesta.writeHead(404).end();
    }
  });

  const puertoDePaginas = await escuchar(paginas, '127.0.0.1');
  const puertoDeMielina = await escuchar(mielina, 'localhost');
  return {
    estado,
    paginas: `http://127.0.0.1:${puertoDePaginas}`,
    mielina: `http://localhost:${puertoDeMielina}`,
    async cerrar() {
      for (const servidor of [paginas, mielina, otro]) servidor.closeAllConnections?.();
      await Promise.all([paginas, mielina, otro].map((servidor) => new Promise((r) => servidor.close(r))));
    },
  };
}
