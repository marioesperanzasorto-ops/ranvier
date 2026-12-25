/*
 * Ranvier (Mielina). Copyright © 2026 Mario Esperanza.
 * Software libre: puedes redistribuirlo o modificarlo con la licencia GNU Affero General Public License, versión 3 o
 * (a tu elección) cualquier versión posterior, publicada por la Free Software Foundation. Se distribuye SIN NINGUNA
 * GARANTÍA. Mira el archivo LICENSE.
 */

/**
 * Lo que Ranvier explica cuando no manda nada: qué pasó y qué se puede hacer. Lo muestran la ventana del botón y, si ya
 * se cerró, la insignia (`fondo/insignia.js`).
 */

const ERRORES = {
  noSePuedeLeer: {
    titulo: 'No puedo leer esta página',
    texto: 'Ranvier no lee las páginas del navegador, las de la tienda de extensiones ni los archivos de tu computadora.',
  },
  esMielina: {
    titulo: 'Ya estás en Mielina',
    texto: 'Abre la página del artículo, del libro o de la noticia que quieres citar, y haz clic ahí en Ranvier.',
  },
  paginaMuyGrande: {
    titulo: 'La página es demasiado grande',
    texto: 'Abre la página de una sola referencia y vuelve a hacer clic en Ranvier.',
  },
  paginaDeError: {
    titulo: 'La página no se abrió bien',
    texto: 'El sitio respondió con un error ({estado}). Vuelve a cargarla o revisa su dirección, y haz clic otra vez en Ranvier.',
  },
  sinReferencias: {
    titulo: 'No encontré una referencia aquí',
    texto: 'Abre la página del artículo, del libro o de la noticia, no el PDF. Si todavía se está cargando, espera un momento '
      + 'y vuelve a intentarlo.',
    reintentar: true,
  },
  ningunaElegida: {
    titulo: 'No elegiste ninguna referencia',
    texto: 'No se mandó nada a Mielina.',
  },
  faltaPermiso: {
    titulo: 'Hace falta un permiso',
    texto: 'Esta página trae los datos de la referencia de otro sitio ({sitio}). Para leerlos, Ranvier necesita permiso '
      + 'para entrar en otros sitios, solo cuando haces clic en él. Se pide una sola vez.',
    permiso: true,
  },
  ninguna: {
    titulo: 'No hay nada que mandar',
    texto: 'No encontré ninguna referencia para mandar a Mielina.',
  },
  demasiadas: {
    titulo: 'Son demasiadas referencias',
    texto: 'Mielina recibe hasta 200 de una vez. Elige menos.',
  },
  muyGrande: {
    titulo: 'Es demasiado para mandar',
    texto: 'Las referencias pasan del tamaño que Mielina recibe de una vez. Elige menos.',
  },
  tardoMucho: {
    titulo: 'El sitio tardó demasiado',
    texto: 'No terminó de dar los datos de la referencia. Vuelve a intentarlo en un momento.',
    reintentar: true,
  },
  falloAlTraducir: {
    titulo: 'Algo falló al leer la referencia',
    texto: 'Vuelve a intentarlo. Si sigue fallando, puede que la página haya cambiado su forma.',
    reintentar: true,
  },
};

/**
 * @param {{ codigo: string, sitio?: string, estado?: number, detalle?: string }} datos
 * @returns {{ titulo: string, texto: string, nota: string, permiso: boolean, reintentar: boolean }}
 */
export function explicarError({ codigo, sitio, estado, detalle }) {
  const conocido = Object.hasOwn(ERRORES, String(codigo)) ? codigo : 'falloAlTraducir';
  const { titulo, texto, permiso = false, reintentar = false } = ERRORES[conocido];
  return {
    titulo,
    texto: texto.replace('{sitio}', sitio || 'otro sitio').replace('{estado}', String(estado || 'sin número')),
    nota: conocido === 'falloAlTraducir' && detalle ? `Detalle: ${detalle}` : '',
    permiso,
    reintentar,
  };
}
