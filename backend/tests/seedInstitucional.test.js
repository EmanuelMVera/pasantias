'use strict';

/**
 * seedInstitucional.test.js — dataset institucional amplio (Fase 1.5).
 *
 * Cubre: escala mínima pedida (20 empresas, 1-3 reclutadores c/u, 60-100
 * alumnos), identidad institucional (admin_empresa nunca crea ofertas),
 * unicidad de postulaciones, integridad referencial, cronología, chats solo
 * entre usuarios relacionados, cero archivos ficticios, namespace aislado de
 * LoginPage/demo status, password nunca pública, idempotencia y --clean, e
 * identidad visual (foto por persona, coherente con su nombre, distinta de
 * las demás y de las del elenco de presentación; logo SVG original por
 * empresa).
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const request = require('supertest');
const app = require('../src/app');
const {
  Usuario, Perfil, Empresa, EmpresaUsuario, Oferta, Postulacion,
  PostulacionHistorialEstado, Mensaje, Notificacion, ActivityLog, Archivo,
  SolicitudReclutador,
} = require('../src/models');
const {
  escenarioInstitucionalExiste,
  ejecutarSeedInstitucional,
  limpiarSoloInstitucional,
  DOMINIO,
  CUIT_PREFIJO,
  EMPRESAS_COUNT,
  ALUMNOS_COUNT,
} = require('../src/utils/seedInstitucional');
const { cerrarConexion } = require('./helpers/cleanup');
const { esCuitValido } = require('../src/validators/common.validator');
const { parsearRetrato, generoDeNombre, logoDemo, LOGOS_DIR } = require('../src/utils/demoIdentidad');
const { RETRATOS_ELENCO } = require('../src/utils/seedPresentacion');

const BACKEND_DIR = path.join(__dirname, '..');

jest.setTimeout(60000); // siembra ~1700 filas — más que el timeout default

describe('seedInstitucional — dataset institucional amplio (Fase 1.5)', () => {
  afterAll(async () => {
    await limpiarSoloInstitucional();
    await cerrarConexion();
  });

  test('escala mínima: 20 empresas, 1-3 reclutadores c/u, 80 alumnos/egresados (dentro de 60-100)', async () => {
    const r = await ejecutarSeedInstitucional({ verbose: false });

    expect(r.empresas).toBe(EMPRESAS_COUNT);
    expect(r.empresas).toBeGreaterThanOrEqual(20);
    expect(r.alumnos).toBe(ALUMNOS_COUNT);
    expect(r.alumnos).toBeGreaterThanOrEqual(60);
    expect(r.alumnos).toBeLessThanOrEqual(100);

    const empresaUsuarios = await EmpresaUsuario.findAll({
      include: [{ model: Empresa, as: 'empresa', attributes: ['cuit'], where: { cuit: { [Op.like]: `${CUIT_PREFIJO}%` } } }],
      attributes: ['empresaId', 'rolInterno'],
    });
    const porEmpresa = {};
    for (const eu of empresaUsuarios) {
      porEmpresa[eu.empresaId] = porEmpresa[eu.empresaId] || { admin_empresa: 0, reclutador: 0 };
      porEmpresa[eu.empresaId][eu.rolInterno]++;
    }
    const empresaIds = Object.keys(porEmpresa);
    expect(empresaIds).toHaveLength(EMPRESAS_COUNT);
    for (const id of empresaIds) {
      expect(porEmpresa[id].admin_empresa).toBe(1); // exactamente 1 admin_empresa por empresa
      expect(porEmpresa[id].reclutador).toBeGreaterThanOrEqual(1);
      expect(porEmpresa[id].reclutador).toBeLessThanOrEqual(3);
    }
  });

  test('identidad corporativa: cada empresa tiene razonSocial + logo SVG original propio, CUIT único y formalmente válido', async () => {
    await ejecutarSeedInstitucional({ verbose: false });
    const empresas = await Empresa.findAll({ where: { cuit: { [Op.like]: `${CUIT_PREFIJO}%` } }, attributes: ['razonSocial', 'logo', 'cuit'] });
    expect(empresas).toHaveLength(EMPRESAS_COUNT);
    const cuits = new Set();
    for (const e of empresas) {
      expect(e.razonSocial).toBeTruthy();
      expect(e.logo).toBe(logoDemo(e.razonSocial));
      expect(fs.existsSync(path.join(LOGOS_DIR, path.basename(e.logo)))).toBe(true);
      expect(cuits.has(e.cuit)).toBe(false);
      expect(esCuitValido(e.cuit)).toBe(true);
      cuits.add(e.cuit);
    }
    expect(new Set(empresas.map((e) => e.logo)).size).toBe(EMPRESAS_COUNT); // un logo distinto por empresa
  });

  test('fotos: cada persona tiene una foto del catálogo, coherente con su nombre, sin repetir (ni con el elenco de presentación)', async () => {
    await ejecutarSeedInstitucional({ verbose: false });
    const usuarios = await Usuario.findAll({
      where: { email: { [Op.iLike]: `%@${DOMINIO}` } }, attributes: ['id', 'nombre', 'rol', 'fotoPerfil'],
    });
    expect(usuarios.length).toBeGreaterThan(0);
    for (const u of usuarios) {
      const r = parsearRetrato(u.fotoPerfil);
      expect(r).not.toBeNull();
      expect(r.genero).toBe(generoDeNombre(u.nombre));
    }
    const fotos = usuarios.map((u) => u.fotoPerfil);
    expect(new Set(fotos).size).toBe(fotos.length);
    expect(fotos.filter((f) => RETRATOS_ELENCO.includes(f))).toEqual([]);

    // Alumnos y egresados: la misma URL en Usuario y Perfil.
    const alumnos = usuarios.filter((u) => u.rol === 'alumno' || u.rol === 'egresado');
    expect(alumnos).toHaveLength(ALUMNOS_COUNT);
    const perfiles = await Perfil.findAll({ where: { usuarioId: alumnos.map((u) => u.id) }, attributes: ['usuarioId', 'fotoPerfil'] });
    expect(perfiles).toHaveLength(ALUMNOS_COUNT);
    for (const p of perfiles) {
      expect(p.fotoPerfil).toBe(alumnos.find((u) => u.id === p.usuarioId).fotoPerfil);
    }
  });

  test('fotos y logos determinísticos: reseedear conserva la foto de cada identidad y el logo de cada empresa', async () => {
    const leer = async () => ({
      fotos: Object.fromEntries((await Usuario.findAll({
        where: { email: { [Op.iLike]: `%@${DOMINIO}` } }, attributes: ['email', 'fotoPerfil'],
      })).map((u) => [u.email, u.fotoPerfil])),
      logos: Object.fromEntries((await Empresa.findAll({
        where: { cuit: { [Op.like]: `${CUIT_PREFIJO}%` } }, attributes: ['cuit', 'logo'],
      })).map((e) => [e.cuit, e.logo])),
    });
    await ejecutarSeedInstitucional({ verbose: false });
    const antes = await leer();
    await ejecutarSeedInstitucional({ verbose: false });
    expect(await leer()).toEqual(antes);
  });

  test('nivel de confianza determinístico: 15 estándar + 5 de confianza, siempre las mismas empresas', async () => {
    await ejecutarSeedInstitucional({ verbose: false });
    const leer = async () => (await Empresa.findAll({
      where: { cuit: { [Op.like]: `${CUIT_PREFIJO}%` } }, attributes: ['cuit', 'nivelConfianza'], order: [['cuit', 'ASC']],
    })).map((e) => `${e.cuit}:${e.nivelConfianza}`);

    const primera = await leer();
    expect(primera.filter((x) => x.endsWith(':confiable'))).toHaveLength(5);
    expect(primera.filter((x) => x.endsWith(':estandar'))).toHaveLength(15);

    await ejecutarSeedInstitucional({ verbose: false });
    expect(await leer()).toEqual(primera); // reseedear no cambia quién es confiable
  });

  test('moderación coherente: las empresas de confianza publican en automático; las estándar pasan por moderación', async () => {
    const r = await ejecutarSeedInstitucional({ verbose: false });
    const empresas = await Empresa.findAll({ where: { cuit: { [Op.like]: `${CUIT_PREFIJO}%` } }, attributes: ['id', 'nivelConfianza'] });
    const confiables = new Set(empresas.filter((e) => e.nivelConfianza === 'confiable').map((e) => e.id));
    const ofertas = await Oferta.findAll({
      where: { empresaId: { [Op.in]: empresas.map((e) => e.id) } }, attributes: ['empresaId', 'estadoModeracion'],
    });

    const auto = ofertas.filter((o) => o.estadoModeracion === 'auto_aprobada');
    expect(auto.length).toBeGreaterThan(0);
    expect(r.ofertasAutoAprobadas).toBe(auto.length);
    for (const o of ofertas) {
      // auto_aprobada ⇔ empresa de confianza
      expect(o.estadoModeracion === 'auto_aprobada').toBe(confiables.has(o.empresaId));
    }
    const deEstandar = new Set(ofertas.filter((o) => !confiables.has(o.empresaId)).map((o) => o.estadoModeracion));
    expect(deEstandar).toEqual(new Set(['aprobada', 'pendiente', 'rechazada']));

    // El filtro "Publicación automática" del admin encuentra resultados reales.
    const { crearAdmin, loginYObtenerToken } = require('./helpers/factories');
    const { limpiarUsuarios } = require('./helpers/cleanup');
    const { usuario: admin, passwordPlana } = await crearAdmin();
    try {
      const token = await loginYObtenerToken(admin.email, passwordPlana);
      const res = await request(app)
        .get('/api/admin/ofertas?estadoModeracion=auto_aprobada&limit=100')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(auto.length);
      expect(res.body.data.every((o) => o.estadoModeracion === 'auto_aprobada')).toBe(true);
    } finally {
      await limpiarUsuarios(admin.id);
    }
  });

  test('casos especiales acotados: 2 reclutadores suspendidos, 3 solicitudes pendientes, algunos usuarios sin último acceso', async () => {
    await ejecutarSeedInstitucional({ verbose: false });
    const empresas = await Empresa.findAll({ where: { cuit: { [Op.like]: `${CUIT_PREFIJO}%` } }, attributes: ['id', 'nivelConfianza'] });
    const empresaIds = empresas.map((e) => e.id);

    const membresias = await EmpresaUsuario.findAll({ where: { empresaId: { [Op.in]: empresaIds } }, attributes: ['empresaId', 'usuarioId', 'rolInterno', 'activo'] });
    const suspendidos = membresias.filter((m) => !m.activo);
    expect(suspendidos).toHaveLength(2);
    expect(suspendidos.every((m) => m.rolInterno === 'reclutador')).toBe(true);
    // Ninguna empresa se queda sin reclutador activo.
    for (const id of empresaIds) {
      expect(membresias.some((m) => m.empresaId === id && m.rolInterno === 'reclutador' && m.activo)).toBe(true);
    }

    const pendientes = await SolicitudReclutador.findAll({ where: { empresaId: { [Op.in]: empresaIds }, estado: 'pendiente' } });
    expect(pendientes).toHaveLength(3);
    const nivel = new Map(empresas.map((e) => [e.id, e.nivelConfianza]));
    expect(pendientes.every((s) => nivel.get(s.empresaId) === 'estandar')).toBe(true);

    const sinAcceso = await Usuario.findAll({
      where: { email: { [Op.iLike]: `%@${DOMINIO}` }, ultimoAcceso: null }, attributes: ['id'],
    });
    expect(sinAcceso.length).toBeGreaterThan(0);
    expect(sinAcceso.length).toBeLessThan(15);
    // Quien nunca ingresó no tiene postulaciones.
    expect(await Postulacion.count({ where: { usuarioId: { [Op.in]: sinAcceso.map((u) => u.id) } } })).toBe(0);
  });

  test('consistencia histórica: solo hay postulaciones a ofertas visibles y el historial termina en el estado actual', async () => {
    await ejecutarSeedInstitucional({ verbose: false });
    const usuarios = await Usuario.findAll({ where: { email: { [Op.iLike]: `%@${DOMINIO}` } }, attributes: ['id'] });
    const postulaciones = await Postulacion.findAll({
      where: { usuarioId: { [Op.in]: usuarios.map((u) => u.id) } },
      attributes: ['id', 'estado'],
      include: [{ model: Oferta, as: 'oferta', attributes: ['estadoModeracion'] }],
    });
    expect(postulaciones.length).toBeGreaterThan(100);
    for (const p of postulaciones) {
      expect(['aprobada', 'auto_aprobada']).toContain(p.oferta.estadoModeracion);
    }

    const historial = await PostulacionHistorialEstado.findAll({
      where: { postulacionId: { [Op.in]: postulaciones.map((p) => p.id) } },
      attributes: ['postulacionId', 'estadoNuevo'], order: [['id', 'ASC']],
    });
    const ultimo = new Map();
    for (const h of historial) ultimo.set(h.postulacionId, h.estadoNuevo);
    for (const p of postulaciones) expect(ultimo.get(p.id)).toBe(p.estado);
  });

  test('ninguna oferta institucional tiene como responsable a un admin_empresa', async () => {
    await ejecutarSeedInstitucional({ verbose: false });
    const empresas = await Empresa.findAll({ where: { cuit: { [Op.like]: `${CUIT_PREFIJO}%` } }, attributes: ['id'] });
    const empresaIds = empresas.map((e) => e.id);
    const ofertas = await Oferta.findAll({ where: { empresaId: { [Op.in]: empresaIds } }, attributes: ['creadaPorUsuarioId'] });
    expect(ofertas.length).toBeGreaterThan(0);

    const adminIds = new Set(
      (await EmpresaUsuario.findAll({ where: { empresaId: { [Op.in]: empresaIds }, rolInterno: 'admin_empresa' }, attributes: ['usuarioId'] }))
        .map((eu) => eu.usuarioId)
    );
    for (const o of ofertas) {
      expect(o.creadaPorUsuarioId).not.toBeNull();
      expect(adminIds.has(o.creadaPorUsuarioId)).toBe(false);
    }
  });

  test('postulaciones únicas (UNIQUE usuarioId+ofertaId) y sin huérfanas', async () => {
    await ejecutarSeedInstitucional({ verbose: false });
    const usuarios = await Usuario.findAll({ where: { email: { [Op.iLike]: `%@${DOMINIO}` } }, attributes: ['id'] });
    const userIds = usuarios.map((u) => u.id);
    const postulaciones = await Postulacion.findAll({ where: { usuarioId: { [Op.in]: userIds } }, attributes: ['usuarioId', 'ofertaId'] });
    expect(postulaciones.length).toBeGreaterThan(0);

    const pares = postulaciones.map((p) => `${p.usuarioId}-${p.ofertaId}`);
    expect(new Set(pares).size).toBe(pares.length);

    const ofertaIds = [...new Set(postulaciones.map((p) => p.ofertaId))];
    const ofertasExistentes = await Oferta.count({ where: { id: { [Op.in]: ofertaIds } } });
    expect(ofertasExistentes).toBe(ofertaIds.length);
  });

  test('cronología: ninguna postulación es anterior a su oferta, ningún historial anterior a su postulación', async () => {
    await ejecutarSeedInstitucional({ verbose: false });
    const usuarios = await Usuario.findAll({ where: { email: { [Op.iLike]: `%@${DOMINIO}` } }, attributes: ['id'] });
    const userIds = usuarios.map((u) => u.id);
    const postulaciones = await Postulacion.findAll({
      where: { usuarioId: { [Op.in]: userIds } },
      attributes: ['id', 'ofertaId', 'createdAt'],
      include: [{ model: Oferta, as: 'oferta', attributes: ['createdAt'] }],
    });
    expect(postulaciones.length).toBeGreaterThan(0);
    for (const p of postulaciones) {
      expect(new Date(p.createdAt).getTime()).toBeGreaterThanOrEqual(new Date(p.oferta.createdAt).getTime());
    }

    const postulacionIds = postulaciones.map((p) => p.id);
    const historial = await PostulacionHistorialEstado.findAll({
      where: { postulacionId: { [Op.in]: postulacionIds } },
      attributes: ['postulacionId', 'createdAt'],
    });
    const postCreatedAt = new Map(postulaciones.map((p) => [p.id, new Date(p.createdAt).getTime()]));
    for (const h of historial) {
      expect(new Date(h.createdAt).getTime()).toBeGreaterThanOrEqual(postCreatedAt.get(h.postulacionId));
    }
  });

  test('chats solo entre usuarios relacionados (mismo equipo, o reclutador responsable ↔ postulante real)', async () => {
    await ejecutarSeedInstitucional({ verbose: false });
    const usuarios = await Usuario.findAll({ where: { email: { [Op.iLike]: `%@${DOMINIO}` } }, attributes: ['id'] });
    const userIds = usuarios.map((u) => u.id);
    const mensajes = await Mensaje.findAll({
      where: { [Op.or]: [{ emisorId: { [Op.in]: userIds } }, { receptorId: { [Op.in]: userIds } }] },
      attributes: ['emisorId', 'receptorId'],
    });
    expect(mensajes.length).toBeGreaterThan(0);

    const membresias = await EmpresaUsuario.findAll({ attributes: ['usuarioId', 'empresaId'] });
    const empresaDeUsuario = new Map(membresias.map((m) => [m.usuarioId, m.empresaId]));
    const postulaciones = await Postulacion.findAll({
      attributes: ['usuarioId', 'ofertaId'],
      include: [{ model: Oferta, as: 'oferta', attributes: ['creadaPorUsuarioId'] }],
    });
    const paresPostulante = new Set(postulaciones.map((p) => `${p.usuarioId}-${p.oferta.creadaPorUsuarioId}`));

    for (const m of mensajes) {
      const mismoEquipo = empresaDeUsuario.has(m.emisorId) && empresaDeUsuario.has(m.receptorId)
        && empresaDeUsuario.get(m.emisorId) === empresaDeUsuario.get(m.receptorId);
      const relacionPostulacion = paresPostulante.has(`${m.emisorId}-${m.receptorId}`) || paresPostulante.has(`${m.receptorId}-${m.emisorId}`);
      expect(mismoEquipo || relacionPostulacion).toBe(true);
    }
  });

  test('notificaciones y auditoría presentes; cero archivos ficticios (CV/logo)', async () => {
    await ejecutarSeedInstitucional({ verbose: false });
    const usuarios = await Usuario.findAll({ where: { email: { [Op.iLike]: `%@${DOMINIO}` } }, attributes: ['id'] });
    const userIds = usuarios.map((u) => u.id);

    const notifs = await Notificacion.count({ where: { usuarioId: { [Op.in]: userIds } } });
    const logs = await ActivityLog.count({ where: { usuarioId: { [Op.in]: userIds } } });
    const archivos = await Archivo.count({ where: { usuarioPropietarioId: { [Op.in]: userIds } } });
    expect(notifs).toBeGreaterThan(0);
    expect(logs).toBeGreaterThan(0);
    expect(archivos).toBe(0);
  });

  test('namespace aislado: ningún usuario institucional aparece en GET /api/demo/status, ninguno tiene rol admin', async () => {
    // Autocontenido: /api/demo/status solo lista cuentas si el escenario de
    // presentación está cargado (no depende de qué test corrió antes).
    const { ejecutarSeedPresentacion } = require('../src/utils/seedPresentacion');
    await ejecutarSeedPresentacion({ verbose: false });
    await ejecutarSeedInstitucional({ verbose: false });

    const admins = await Usuario.count({ where: { email: { [Op.iLike]: `%@${DOMINIO}` }, rol: 'admin' } });
    expect(admins).toBe(0);

    const res = await request(app).get('/api/demo/status');
    expect(res.status).toBe(200);
    expect(res.body.accounts).toHaveLength(3);
    const emails = res.body.accounts.map((c) => c.email);
    expect(emails.some((e) => e.endsWith(`@${DOMINIO}`))).toBe(false);
  });

  test('password nunca es la pública "Demo1234!" y ningún usuario institucional puede loguearse con ella', async () => {
    await ejecutarSeedInstitucional({ verbose: false });
    const cualquiera = await Usuario.findOne({ where: { email: { [Op.iLike]: `%@${DOMINIO}` } } });
    const res = await request(app).post('/api/auth/login').send({ email: cualquiera.email, password: 'Demo1234!' });
    expect(res.status).toBe(401);
  });

  test('idempotente: correr el seed dos veces deja exactamente los mismos conteos', async () => {
    const r1 = await ejecutarSeedInstitucional({ verbose: false });
    const r2 = await ejecutarSeedInstitucional({ verbose: false });
    expect(r2).toEqual(expect.objectContaining({
      empresas: r1.empresas, reclutadores: r1.reclutadores, alumnos: r1.alumnos,
      ofertas: r1.ofertas, postulaciones: r1.postulaciones,
    }));

    const totalUsuarios = await Usuario.count({ where: { email: { [Op.iLike]: `%@${DOMINIO}` } } });
    expect(totalUsuarios).toBe(EMPRESAS_COUNT + r1.reclutadores + ALUMNOS_COUNT);
  });

  test('--clean real (subprocess): limpia el namespace sin volver a sembrar', async () => {
    await ejecutarSeedInstitucional({ verbose: false });
    expect(await escenarioInstitucionalExiste()).toBe(true);

    execFileSync('node', ['src/utils/seedInstitucional.js', '--clean'], {
      cwd: BACKEND_DIR, env: { ...process.env }, stdio: 'pipe',
    });

    expect(await escenarioInstitucionalExiste()).toBe(false);
    const total = await Usuario.count({ where: { email: { [Op.iLike]: `%@${DOMINIO}` } } });
    expect(total).toBe(0);
  });
});
