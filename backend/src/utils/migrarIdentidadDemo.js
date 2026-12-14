/**
 * migrarIdentidadDemo.js — actualiza EN EL LUGAR la identidad visual de los
 * datos ficticios ya sembrados (escenario S.H.I.E.L.D. → NovaBridge, fotos de
 * Random User, logos SVG), sin borrar ni volver a crear nada.
 *
 * Qué toca (solo por identificadores EXACTOS de los seeds):
 *   - Presentación: los 15 usuarios del elenco (email viejo o nuevo exacto, y
 *     además nombre/apellido del elenco viejo o nuevo — si no coincide, aborta
 *     sin tocar nada), sus Perfiles, la empresa demo (razón social vieja o
 *     nueva + CUIT ficticio del seed), sus solicitudes de reclutador, y los
 *     textos del escenario que nombran al elenco viejo: mensajes ENTRE usuarios
 *     del elenco, sus notificaciones, postulaciones a las ofertas de la empresa
 *     demo y el detalle de su auditoría.
 *   - Institucional: foto de cada usuario por email exacto (Usuario y Perfil)
 *     y logo de cada empresa por CUIT exacto (identidadInstitucional()).
 *
 * Conserva ids, relaciones, contraseñas, roles, permisos, estados y fechas
 * (`silent: true`: no toca updatedAt). Nunca toca un usuario fuera de esas
 * listas. Transaccional (todo o nada) e idempotente (una segunda corrida no
 * cambia nada). Los seeds nuevos no lo necesitan: ya siembran la identidad nueva.
 *
 * Uso (desde backend/):
 *   node src/utils/migrarIdentidadDemo.js            → SIMULACIÓN: muestra qué cambiaría y hace rollback
 *   node src/utils/migrarIdentidadDemo.js --aplicar  → aplica los cambios (commit)
 */

'use strict';

require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const { Op } = require('sequelize');
const { config } = require('../config/env');
const { bloquearSiProd } = require('./seedGuards');
const {
  sequelize, Usuario, Perfil, Empresa, Oferta, Postulacion, PostulacionHistorialEstado,
  Notificacion, Mensaje, ActivityLog, SolicitudReclutador,
} = require('../models');
const {
  EMP_ADMIN, RECLUTA, ALUMNO, RECLUTA_2, RECLUTA_3, CANDIDATOS_SINTETICOS, SOLICITUD_RECLUTADOR_PENDIENTE,
  RAZON_SOCIAL, EMPRESA_CUIT, LEGACY_PRESENTACION, LOGO_EMPRESA_URL,
} = require('./seedPresentacion');
const { identidadInstitucional, DOMINIO } = require('./seedInstitucional');

// Elenco ANTERIOR (seedPresentacion antes de 2026-12-14) → identidad actual.
// Identificadores exactos: email + nombre + apellido de cada cuenta vieja.
const cand = (n) => CANDIDATOS_SINTETICOS.find((c) => c.n === n);
const ELENCO = [
  [{ email: 'empresa@demo.com', nombre: 'Nick', apellido: 'Fury' }, EMP_ADMIN],
  [{ email: 'reclutador@demo.com', nombre: 'Tony', apellido: 'Stark' }, RECLUTA],
  [{ email: 'alumno@demo.com', nombre: 'Peter', apellido: 'Parker' }, ALUMNO],
  [{ email: 'thor.odinson@demo.invalid', nombre: 'Thor', apellido: 'Odinson' }, RECLUTA_2],
  [{ email: 'steve.rogers@demo.invalid', nombre: 'Steve', apellido: 'Rogers' }, RECLUTA_3],
  [{ email: 'kate.bishop@demo.invalid', nombre: 'Kate', apellido: 'Bishop' }, cand(1)],
  [{ email: 'miles.morales@demo.invalid', nombre: 'Miles', apellido: 'Morales' }, cand(2)],
  [{ email: 'america.chavez@demo.invalid', nombre: 'America', apellido: 'Chavez' }, cand(3)],
  [{ email: 'riri.williams@demo.invalid', nombre: 'Riri', apellido: 'Williams' }, cand(4)],
  [{ email: 'shuri@demo.invalid', nombre: 'Shuri', apellido: '' }, cand(5)],
  [{ email: 'cassie.lang@demo.invalid', nombre: 'Cassie', apellido: 'Lang' }, cand(6)],
  [{ email: 'billy.maximoff@demo.invalid', nombre: 'Billy', apellido: 'Maximoff' }, cand(7)],
  [{ email: 'harley.keener@demo.invalid', nombre: 'Harley', apellido: 'Keener' }, cand(8)],
  [{ email: 'tommy.maximoff@demo.invalid', nombre: 'Tommy', apellido: 'Maximoff' }, cand(9)],
  [{ email: 'kamala.khan@demo.invalid', nombre: 'Kamala', apellido: 'Khan' }, cand(10)],
];
const SOLICITUD_ANTERIOR = { email: 'sam.wilson@demo.invalid', nombre: 'Sam', apellido: 'Wilson' };
const RAZON_SOCIAL_ANTERIOR = 'S.H.I.E.L.D.';
const SITIO_ANTERIOR = 'https://shield-tecnologia.demo.invalid';
const SITIO_NUEVO = 'https://novabridge.demo.invalid';
const LINKS_ALUMNO = [
  ['https://linkedin.com/in/peter-parker-itb', 'https://linkedin.com/in/tomas-gonzalez-itb'],
  ['https://github.com/peterparker-itb', 'https://github.com/tomasgonzalez-itb'],
  ['https://peterparker-itb.demo.invalid', 'https://tomasgonzalez-itb.demo.invalid'],
];

const completo = (p) => `${p.nombre} ${p.apellido ?? ''}`.trim();
const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Reemplazos de texto, en orden: nombres completos, razón social y después los
// nombres de pila que los textos del seed viejo usaban solos (nunca "Miles" ni
// "America", que también son palabras comunes).
const REEMPLAZOS = [
  ...ELENCO.map(([viejo, nuevo]) => [new RegExp(`\\b${escapar(completo(viejo))}\\b`, 'g'), completo(nuevo)]),
  [/\bSam Wilson\b/g, completo(SOLICITUD_RECLUTADOR_PENDIENTE)],
  [new RegExp(escapar(RAZON_SOCIAL_ANTERIOR), 'g'), RAZON_SOCIAL],
  ...ELENCO
    .filter(([viejo]) => ['Nick', 'Tony', 'Peter', 'Thor', 'Steve', 'Kate', 'Harley'].includes(viejo.nombre))
    .map(([viejo, nuevo]) => [new RegExp(`\\b${viejo.nombre}\\b`, 'g'), nuevo.nombre]),
];
function reemplazarTexto(texto) {
  if (typeof texto !== 'string' || !texto) return texto;
  return REEMPLAZOS.reduce((t, [re, nuevo]) => t.replace(re, nuevo), texto);
}

/** Actualiza en cada fila los campos de texto que cambian; devuelve cuántas filas tocó. */
async function reescribirTextos(Modelo, filas, campos, transaction) {
  let n = 0;
  for (const f of filas) {
    const cambios = {};
    for (const c of campos) {
      const nuevo = reemplazarTexto(f[c]);
      if (nuevo !== f[c]) cambios[c] = nuevo;
    }
    if (Object.keys(cambios).length) {
      await Modelo.update(cambios, { where: { id: f.id }, transaction, silent: true });
      n += 1;
    }
  }
  return n;
}

// ── Presentación ────────────────────────────────────────────────────────────

async function migrarPresentacion(transaction, r) {
  const empresas = await Empresa.findAll({
    where: {
      razonSocial: { [Op.in]: [RAZON_SOCIAL_ANTERIOR, RAZON_SOCIAL] },
      cuit: { [Op.in]: [EMPRESA_CUIT, ...LEGACY_PRESENTACION.cuits] },
    },
    paranoid: false,
    transaction,
  });
  if (empresas.length > 1) throw new Error(`Hay ${empresas.length} empresas demo (vieja y nueva a la vez): usar db:showcase:reset en lugar de esta migración.`);
  const empresa = empresas[0];
  if (!empresa) {
    r.avisos.push('No hay empresa demo de presentación: nada que migrar en el escenario dirigido.');
    return;
  }

  // 1. Usuarios del elenco (verificación completa antes de escribir nada).
  const plan = [];
  for (const [viejo, nuevo] of ELENCO) {
    const filas = await Usuario.findAll({
      where: { email: { [Op.in]: [viejo.email, nuevo.email] } }, paranoid: false, transaction,
    });
    if (filas.length === 0) { r.avisos.push(`No existe ${viejo.email} ni ${nuevo.email} (se omite).`); continue; }
    if (filas.length > 1) throw new Error(`${viejo.email} y ${nuevo.email} existen a la vez: no se puede renombrar sin duplicar.`);
    const u = filas[0];
    const esViejo = u.nombre === viejo.nombre && (u.apellido ?? '') === viejo.apellido;
    const esNuevo = u.nombre === nuevo.nombre && (u.apellido ?? '') === nuevo.apellido;
    if (!esViejo && !esNuevo) {
      throw new Error(`${u.email} no es una cuenta del elenco demo (nombre "${completo(u)}"): no se toca nada.`);
    }
    plan.push({ u, nuevo });
  }
  const ids = plan.map((p) => p.u.id);

  for (const { u, nuevo } of plan) {
    const cambios = {};
    if (u.email !== nuevo.email) cambios.email = nuevo.email;
    if (u.nombre !== nuevo.nombre) cambios.nombre = nuevo.nombre;
    if ((u.apellido ?? '') !== nuevo.apellido) cambios.apellido = nuevo.apellido;
    if (u.fotoPerfil !== nuevo.foto) cambios.fotoPerfil = nuevo.foto;
    if (Object.keys(cambios).length) {
      await Usuario.update(cambios, { where: { id: u.id }, transaction, silent: true });
      r.usuarios += 1;
    }
    if (u.rol === 'alumno' || u.rol === 'egresado') {
      const perfil = await Perfil.findOne({ where: { usuarioId: u.id }, transaction });
      if (perfil) {
        const cp = {};
        if (perfil.fotoPerfil !== nuevo.foto) cp.fotoPerfil = nuevo.foto;
        for (const campo of ['linkedin', 'github', 'portfolio']) {
          const par = LINKS_ALUMNO.find(([viejo]) => viejo === perfil[campo]);
          if (par) cp[campo] = par[1];
        }
        const desc = reemplazarTexto(perfil.descripcion);
        if (desc !== perfil.descripcion) cp.descripcion = desc;
        if (Object.keys(cp).length) {
          await Perfil.update(cp, { where: { id: perfil.id }, transaction, silent: true });
          r.perfiles += 1;
        }
      }
    }
  }

  // 2. Empresa demo.
  const ce = {};
  if (empresa.razonSocial !== RAZON_SOCIAL) ce.razonSocial = RAZON_SOCIAL;
  if (empresa.logo !== LOGO_EMPRESA_URL) ce.logo = LOGO_EMPRESA_URL;
  if (empresa.sitioWeb === SITIO_ANTERIOR) ce.sitioWeb = SITIO_NUEVO;
  const desc = reemplazarTexto(empresa.descripcion);
  if (desc !== empresa.descripcion) ce.descripcion = desc;
  if (Object.keys(ce).length) {
    await Empresa.update(ce, { where: { id: empresa.id }, transaction, silent: true });
    r.empresas += 1;
  }

  // 3. Solicitudes de reclutador de la empresa demo (por email exacto).
  const solicitudes = [...ELENCO, [SOLICITUD_ANTERIOR, SOLICITUD_RECLUTADOR_PENDIENTE]];
  for (const [viejo, nuevo] of solicitudes) {
    const [n] = await SolicitudReclutador.update(
      { nombre: nuevo.nombre, apellido: nuevo.apellido, email: nuevo.email },
      { where: { empresaId: empresa.id, email: viejo.email }, transaction, silent: true },
    );
    r.solicitudes += n;
  }

  if (ids.length === 0) return;

  // 4. Textos del escenario que nombran al elenco viejo.
  const ofertas = await Oferta.findAll({ where: { empresaId: empresa.id }, paranoid: false, transaction });
  const ofertaIds = ofertas.map((o) => o.id);
  r.textos += await reescribirTextos(Oferta, ofertas, ['descripcion'], transaction);

  const mensajes = await Mensaje.findAll({
    where: { emisorId: { [Op.in]: ids }, receptorId: { [Op.in]: ids } }, transaction,
  });
  r.textos += await reescribirTextos(Mensaje, mensajes, ['mensaje'], transaction);

  const notifs = await Notificacion.findAll({ where: { usuarioId: { [Op.in]: ids } }, transaction });
  r.textos += await reescribirTextos(Notificacion, notifs, ['titulo', 'mensaje'], transaction);

  const posts = ofertaIds.length
    ? await Postulacion.findAll({ where: { usuarioId: { [Op.in]: ids }, ofertaId: { [Op.in]: ofertaIds } }, transaction })
    : [];
  r.textos += await reescribirTextos(Postulacion, posts, ['cartaPresentacion', 'notasEmpresa'], transaction);
  if (posts.length) {
    const hist = await PostulacionHistorialEstado.findAll({ where: { postulacionId: { [Op.in]: posts.map((p) => p.id) } }, transaction });
    r.textos += await reescribirTextos(PostulacionHistorialEstado, hist, ['motivo', 'notaInterna'], transaction);
  }

  // Auditoría ficticia del elenco: el detalle guarda la razón social vieja.
  const logs = await ActivityLog.findAll({ where: { usuarioId: { [Op.in]: ids } }, transaction });
  for (const l of logs) {
    if (!l.detalle) continue;
    const antes = JSON.stringify(l.detalle);
    const despues = reemplazarTexto(antes);
    if (despues !== antes) {
      await ActivityLog.update({ detalle: JSON.parse(despues) }, { where: { id: l.id }, transaction, silent: true });
      r.textos += 1;
    }
  }
}

// ── Institucional ───────────────────────────────────────────────────────────

async function migrarInstitucional(transaction, r) {
  const { fotos, logos } = identidadInstitucional();

  const usuarios = await Usuario.findAll({
    where: { email: { [Op.in]: [...fotos.keys()] } }, attributes: ['id', 'email', 'rol', 'fotoPerfil'], transaction,
  });
  for (const u of usuarios) {
    if (!u.email.endsWith(`@${DOMINIO}`)) continue; // defensa extra: solo el namespace reservado
    const foto = fotos.get(u.email);
    if (u.fotoPerfil !== foto) {
      await Usuario.update({ fotoPerfil: foto }, { where: { id: u.id }, transaction, silent: true });
      r.usuarios += 1;
    }
    if (u.rol === 'alumno' || u.rol === 'egresado') {
      const [n] = await Perfil.update(
        { fotoPerfil: foto },
        { where: { usuarioId: u.id, [Op.or]: [{ fotoPerfil: null }, { fotoPerfil: { [Op.ne]: foto } }] }, transaction, silent: true },
      );
      r.perfiles += n;
    }
  }
  if (usuarios.length === 0) r.avisos.push('No hay dataset institucional: nada que migrar ahí.');

  const empresas = await Empresa.findAll({
    where: { cuit: { [Op.in]: [...logos.keys()] } }, attributes: ['id', 'cuit', 'logo'], paranoid: false, transaction,
  });
  for (const e of empresas) {
    const logo = logos.get(e.cuit);
    if (e.logo !== logo) {
      await Empresa.update({ logo }, { where: { id: e.id }, transaction, silent: true });
      r.empresas += 1;
    }
  }
}

async function migrarIdentidadDemo({ aplicar = false } = {}) {
  const r = { usuarios: 0, perfiles: 0, empresas: 0, solicitudes: 0, textos: 0, avisos: [] };
  const transaction = await sequelize.transaction();
  try {
    await migrarPresentacion(transaction, r);
    await migrarInstitucional(transaction, r);
    if (aplicar) await transaction.commit();
    else await transaction.rollback();
    return r;
  } catch (err) {
    await transaction.rollback();
    throw err;
  }
}

module.exports = { migrarIdentidadDemo, reemplazarTexto };

// ── CLI ─────────────────────────────────────────────────────────────────────

if (require.main === module) {
  bloquearSiProd('migrarIdentidadDemo', { overrideEnv: 'ALLOW_PRODUCTION_DEMO_SEED' });
  const aplicar = process.argv.includes('--aplicar');

  (async () => {
    try {
      await sequelize.authenticate();
      console.log(`✅ Conectado a "${config.db.name || 'DATABASE_URL'}".`);
      console.log(aplicar ? '✍️  Aplicando cambios (commit al final).' : '🔎 SIMULACIÓN: se calcula todo y se hace rollback (usar --aplicar para guardar).');
      const r = await migrarIdentidadDemo({ aplicar });
      console.log(`  Usuarios actualizados:     ${r.usuarios}`);
      console.log(`  Perfiles actualizados:     ${r.perfiles}`);
      console.log(`  Empresas actualizadas:     ${r.empresas}`);
      console.log(`  Solicitudes actualizadas:  ${r.solicitudes}`);
      console.log(`  Textos actualizados:       ${r.textos}`);
      for (const a of r.avisos) console.log(`  ℹ️  ${a}`);
      console.log(aplicar ? '✅ Listo. Verificar con: npm run db:seed:showcase:status' : '↩️  Rollback (simulación). Nada fue modificado.');
      process.exit(0);
    } catch (err) {
      console.error('❌ Migración abortada (rollback, nada fue modificado):', err.message || err);
      process.exit(1);
    }
  })();
}
