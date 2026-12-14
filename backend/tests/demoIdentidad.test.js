'use strict';

/**
 * demoIdentidad.test.js — identidad visual de los datos ficticios (unitario,
 * sin base de datos): catálogo de retratos, asignación explícita de
 * presentación por nombre, asignador determinístico y logos SVG originales.
 */

const fs = require('fs');
const path = require('path');
const {
  CATALOGO, GENERO_POR_NOMBRE, LOGOS_DIR, crearAsignadorRetratos, generoDeNombre,
  logoDemo, parsearRetrato, retrato, slug,
} = require('../src/utils/demoIdentidad');
const {
  EMP_ADMIN, RECLUTA, ALUMNO, RECLUTA_2, RECLUTA_3, CANDIDATOS_SINTETICOS, RETRATOS_ELENCO,
  RAZON_SOCIAL, LOGO_EMPRESA_URL,
} = require('../src/utils/seedPresentacion');
const { EMPRESAS_COUNT } = require('../src/utils/seedInstitucional');

describe('demoIdentidad — fotos y logos de los datos ficticios', () => {
  test('catálogo: franjas disjuntas, índices válidos y suficientes para no repetir fotos', () => {
    for (const genero of ['F', 'M']) {
      const { joven, adulto } = CATALOGO[genero];
      const todos = [...joven, ...adulto];
      expect(new Set(todos).size).toBe(todos.length);
      for (const n of todos) expect(Number.isInteger(n) && n >= 0 && n <= 99).toBe(true);
      expect(todos.length).toBeGreaterThanOrEqual(75);
    }
  });

  test('retrato() y parsearRetrato() son inversas; fuera de rango falla', () => {
    expect(retrato('F', 7)).toBe('https://randomuser.me/api/portraits/women/7.jpg');
    expect(retrato('M', 99)).toBe('https://randomuser.me/api/portraits/men/99.jpg');
    expect(parsearRetrato(retrato('F', 42))).toEqual({ genero: 'F', n: 42 });
    expect(parsearRetrato('https://i.pravatar.cc/150?img=5')).toBeNull();
    expect(() => retrato('M', 100)).toThrow();
    expect(() => retrato('X', 1)).toThrow();
  });

  test('un nombre sin presentación asignada hace fallar en vez de adivinar', () => {
    expect(() => generoDeNombre('Nombre Inexistente')).toThrow(/GENERO_POR_NOMBRE/);
  });

  test('elenco de presentación: foto explícita, coherente con el nombre, una distinta por persona', () => {
    const elenco = [EMP_ADMIN, RECLUTA, ALUMNO, RECLUTA_2, RECLUTA_3, ...CANDIDATOS_SINTETICOS];
    expect(elenco).toHaveLength(15);
    for (const p of elenco) {
      const r = parsearRetrato(p.foto);
      expect(r).not.toBeNull();
      expect(r.genero).toBe(generoDeNombre(p.nombre));
      expect([...CATALOGO[r.genero].joven, ...CATALOGO[r.genero].adulto]).toContain(r.n);
    }
    expect(new Set(RETRATOS_ELENCO).size).toBe(15);
    expect(RETRATOS_ELENCO).toEqual(elenco.map((p) => p.foto));
  });

  test('asignador: determinístico, coherente, sin repetir y respetando las fotos reservadas', () => {
    const nombres = Object.keys(GENERO_POR_NOMBRE);
    const corrida = () => {
      const asignar = crearAsignadorRetratos({ reservados: RETRATOS_ELENCO });
      return nombres.flatMap((n, i) => [asignar(n, i % 2 ? 'joven' : 'adulto'), asignar(n, 'joven')]);
    };
    const a = corrida();
    expect(corrida()).toEqual(a); // misma secuencia → mismas fotos
    expect(new Set(a).size).toBe(a.length);
    expect(a.filter((f) => RETRATOS_ELENCO.includes(f))).toEqual([]);
    a.forEach((f, i) => expect(parsearRetrato(f).genero).toBe(GENERO_POR_NOMBRE[nombres[Math.floor(i / 2)]]));
  });

  test('logos: un SVG original por empresa ficticia, sin scripts ni recursos externos', () => {
    expect(slug('Ámbar Group')).toBe('ambar-group');
    expect(LOGO_EMPRESA_URL).toBe(logoDemo(RAZON_SOCIAL));

    const svgs = fs.readdirSync(LOGOS_DIR).filter((f) => f.endsWith('.svg'));
    expect(svgs).toHaveLength(EMPRESAS_COUNT + 1); // 20 institucionales + la de presentación
    expect(svgs).toContain(path.basename(LOGO_EMPRESA_URL));
    for (const f of svgs) {
      const contenido = fs.readFileSync(path.join(LOGOS_DIR, f), 'utf8');
      expect(contenido.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
      expect(contenido).not.toMatch(/<script|<foreignObject|href=|url\(|on[a-z]+=/i);
    }
  });
});
