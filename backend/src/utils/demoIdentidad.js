/**
 * demoIdentidad.js — identidad visual de las PERSONAS y EMPRESAS ficticias de
 * los seeds de demo (seedPresentacion.js y seedInstitucional.js).
 *
 * FOTOGRAFÍAS DE PERSONAS
 *   Catálogo: Random User Generator (https://randomuser.me/photos), retratos
 *   de placeholder pensados para prototipos. El sitio declara que "all
 *   randomly generated photos were hand picked from the authorized section of
 *   UI Faces" (https://randomuser.me/copyright). Son archivos ESTÁTICOS con
 *   URL fija (`/api/portraits/{men|women}/{0..99}.jpg`): la misma URL devuelve
 *   siempre la misma foto (nunca una imagen aleatoria por request).
 *
 *   El GÉNERO del retrato sale únicamente de la carpeta del catálogo (men /
 *   women), que ya viene clasificada por el proveedor, y el de cada persona
 *   ficticia de una asignación EXPLÍCITA por nombre de pila
 *   (GENERO_POR_NOMBRE). Nunca se infiere nada de la imagen.
 *
 *   Curaduría manual (CATALOGO): se descartaron duplicados internos del
 *   catálogo, selfies, gestos y fotos en blanco y negro, y el resto se separó
 *   en dos franjas de presentación ("joven" para alumnos/egresados, "adulto"
 *   para reclutadores y responsables de cuenta) para que cada foto acompañe
 *   el rol de la persona. Es una decisión de presentación de la demo, no un
 *   dato de la persona: no se guarda en la base.
 *
 *   Almacenamiento: URL https externa en `Usuario.fotoPerfil` (y en
 *   `Perfil.fotoPerfil` para alumnos/egresados) — mismo criterio que ya
 *   usaban los seeds: nunca un objeto R2 ni una fila Archivo. La CSP del
 *   frontend (vercel.json, `img-src 'self' data: blob: https:`) ya lo admite.
 *
 * LOGOS DE EMPRESAS
 *   Diseños originales en SVG (sin marcas reales), uno por empresa ficticia,
 *   servidos como recursos estáticos del frontend en
 *   `frontend/public/demo/logos/<slug>.svg`. `Empresa.logo` guarda la ruta
 *   relativa `/demo/logos/<slug>.svg`, que el navegador resuelve contra el
 *   mismo origen del frontend (`img-src 'self'`), en local (Vite) y en Vercel.
 */

'use strict';

const path = require('path');

// ── Fotografías ─────────────────────────────────────────────────────────────

const RETRATOS_BASE = 'https://randomuser.me/api/portraits';
const CARPETA = Object.freeze({ F: 'women', M: 'men' });

/**
 * Catálogo curado por género y franja. Índices del catálogo (0..99) de cada
 * carpeta; listas disjuntas. Los índices que no figuran quedaron descartados
 * (ver cabecera).
 */
const CATALOGO = Object.freeze({
  M: Object.freeze({
    joven: Object.freeze([1, 4, 9, 10, 14, 15, 16, 18, 19, 22, 26, 27, 28, 33, 35, 37, 40, 42, 43, 44, 45, 46, 47, 48,
      50, 51, 53, 56, 57, 58, 60, 62, 65, 71, 73, 77, 81, 85, 86, 89, 90, 91, 94, 95, 96, 98]),
    adulto: Object.freeze([5, 7, 8, 11, 13, 20, 21, 24, 29, 30, 31, 32, 34, 36, 49, 54, 55, 59, 61, 64, 69, 72, 74, 75,
      78, 79, 80, 82, 83, 84, 87, 88, 97]),
  }),
  F: Object.freeze({
    joven: Object.freeze([1, 5, 6, 8, 10, 11, 12, 15, 17, 19, 20, 24, 25, 27, 29, 30, 31, 32, 37, 40, 42, 44, 46, 48,
      49, 51, 54, 60, 64, 66, 67, 68, 70, 71, 72, 73, 74, 75, 77, 78, 79, 80, 81, 82, 84, 90, 91, 95, 97, 98]),
    adulto: Object.freeze([0, 2, 3, 4, 14, 23, 26, 36, 39, 41, 43, 52, 53, 58, 59, 61, 62, 63, 69, 76, 83, 85, 86, 87,
      88, 94, 96]),
  }),
});

/** URL del retrato `n` (0..99) del catálogo de género `genero` ('F' | 'M'). */
function retrato(genero, n) {
  if (!CARPETA[genero]) throw new Error(`Género de retrato inválido: "${genero}"`);
  if (!Number.isInteger(n) || n < 0 || n > 99) throw new Error(`Índice de retrato fuera de rango: ${n}`);
  return `${RETRATOS_BASE}/${CARPETA[genero]}/${n}.jpg`;
}

const RETRATO_RE = /^https:\/\/randomuser\.me\/api\/portraits\/(men|women)\/(\d{1,2})\.jpg$/;

/** Inversa de retrato(): { genero, n } o null si la URL no es del catálogo. */
function parsearRetrato(url) {
  const m = RETRATO_RE.exec(url || '');
  return m ? { genero: m[1] === 'women' ? 'F' : 'M', n: Number(m[2]) } : null;
}

/**
 * Presentación (femenina/masculina) de cada NOMBRE DE PILA usado por los
 * seeds de demo. Asignación explícita: un nombre que no figure acá hace
 * fallar el seed en vez de adivinar.
 */
const GENERO_POR_NOMBRE = Object.freeze({
  // seedPresentacion.js
  Marcelo: 'M', Nicolás: 'M', Tomás: 'M', Federico: 'M', Santiago: 'M', Sebastián: 'M',
  Joaquín: 'M', Mateo: 'M', Lautaro: 'M', Bruno: 'M',
  Sofía: 'F', Valentina: 'F', Camila: 'F', Martina: 'F', Lucía: 'F', Julieta: 'F',
  // seedInstitucional.js (NOMBRES)
  Mariana: 'F', Gonzalo: 'M', Rocío: 'F', Emiliano: 'M', Antonella: 'F', Daniela: 'F',
  Maximiliano: 'M', Pilar: 'F', Guadalupe: 'F', Rodrigo: 'M', Victoria: 'F', Cristian: 'M',
  Luciana: 'F', Matías: 'M', Ayelén: 'F', Zoe: 'F', Gastón: 'M', Yamila: 'F', Alejandro: 'M',
  Brenda: 'F', Ezequiel: 'M', Paulina: 'F', Leandro: 'M', Melina: 'F', Ramiro: 'M',
  Ariadna: 'F', Ulises: 'M',
});

function generoDeNombre(nombre) {
  const g = GENERO_POR_NOMBRE[nombre];
  if (!g) throw new Error(`Nombre sin presentación asignada en GENERO_POR_NOMBRE (demoIdentidad.js): "${nombre}"`);
  return g;
}

/**
 * Asignador DETERMINÍSTICO de retratos: recorre el catálogo en orden fijo,
 * sin repetir y salteando los `reservados` (URLs ya usadas por otro seed).
 * La misma secuencia de llamadas produce siempre las mismas fotos, así cada
 * identidad conserva su foto al volver a sembrar.
 *
 * Si se agota la franja pedida, sigue con la otra franja del mismo género;
 * solo si se agota todo el género vuelve a empezar (repite fotos).
 *
 * @param {{ reservados?: string[] }} [opts]
 * @returns {(nombre: string, franja: 'joven'|'adulto') => string}
 */
function crearAsignadorRetratos({ reservados = [] } = {}) {
  const usados = { F: new Set(), M: new Set() };
  for (const url of reservados) {
    const r = parsearRetrato(url);
    if (r) usados[r.genero].add(r.n);
  }
  const vueltas = { F: 0, M: 0 };

  return function asignar(nombre, franja) {
    const genero = generoDeNombre(nombre);
    const otra = franja === 'joven' ? 'adulto' : 'joven';
    if (!CATALOGO[genero][franja]) throw new Error(`Franja de retrato inválida: "${franja}"`);
    for (const lista of [CATALOGO[genero][franja], CATALOGO[genero][otra]]) {
      const n = lista.find((i) => !usados[genero].has(i));
      if (n !== undefined) {
        usados[genero].add(n);
        return retrato(genero, n);
      }
    }
    // Catálogo agotado (no pasa con los volúmenes actuales): repetir en orden.
    const todos = [...CATALOGO[genero][franja], ...CATALOGO[genero][otra]];
    return retrato(genero, todos[vueltas[genero]++ % todos.length]);
  };
}

// ── Logos ───────────────────────────────────────────────────────────────────

const LOGOS_RUTA_PUBLICA = '/demo/logos';
/** Carpeta física de los SVG (la usan los tests para verificar que existen). */
const LOGOS_DIR = path.join(__dirname, '../../../frontend/public/demo/logos');

/** "Ámbar Group" → "ambar-group". */
const slug = (texto) => texto
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');

/** Ruta pública del logo SVG original de una empresa ficticia. */
const logoDemo = (razonSocial) => `${LOGOS_RUTA_PUBLICA}/${slug(razonSocial)}.svg`;

module.exports = {
  CATALOGO,
  GENERO_POR_NOMBRE,
  LOGOS_DIR,
  LOGOS_RUTA_PUBLICA,
  crearAsignadorRetratos,
  generoDeNombre,
  logoDemo,
  parsearRetrato,
  retrato,
  slug,
};
