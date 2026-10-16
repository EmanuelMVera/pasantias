/**
 * UserMenu.jsx — avatar + dropdown del usuario autenticado.
 *
 * Lo comparten el Navbar (alumno/egresado/empresa, fondo oscuro) y la topbar
 * del shell admin (fondo claro): `tone` elige el estilo del trigger.
 *
 * Contrato (e2e/responsive.spec.js):
 * - el trigger es un <button aria-haspopup="true"> (único en la página con ese
 *   valor) con `aria-expanded`;
 * - el dropdown es su HERMANO inmediato (no su hijo: no se anidan controles).
 *
 * Identidad: admin_empresa se muestra como la EMPRESA (logo + razón social);
 * el reclutador como PERSONA. Es solo visual: el backend decide permisos.
 *
 * `nombreCompleto`: muestra nombre y apellido en el disparador sobre fondo
 * oscuro (el reclutador se identifica como persona: "Diego Herrera").
 *
 * `links`: accesos de cuenta dentro del menú ([{ to, label, icon }]), p. ej.
 * "Seguridad de mi cuenta" en el shell del administrador de empresa.
 */

import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useEmpresa } from '../../hooks/useEmpresa';
import Avatar from '../Avatar/Avatar';
import { BrandMark } from '../Brand/Brand';
import Icon from '../ui/Icon';
import styles from './UserMenu.module.css';

const ROL_LEGIBLE = {
  admin: 'Administrador del sistema',
  alumno: 'Alumno',
  egresado: 'Egresado',
  empresa: 'Empresa',
};

export default function UserMenu({
  tone = 'dark', noLeidas = 0, prioridadAlta = false, onOpen, mostrarRol = false, links = [], nombreCompleto: mostrarNombreCompleto = false,
}) {
  const { usuario, logout } = useAuth();
  const { empresa, esAdminEmpresa, esReclutador } = useEmpresa();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!usuario) return null;

  const handleLogout = async () => {
    setOpen(false);
    // Esperar a que se limpie la sesión ANTES de navegar: si no, `usuario`
    // sigue presente, AppRoutes rebota a la home del rol y esa página dispara
    // fetches que terminan en 401 → hard redirect a /login.
    await logout();
    navigate('/');
  };

  const esVistaEmpresaAdmin = usuario.rol === 'empresa' && esAdminEmpresa;
  const esVistaReclutador = usuario.rol === 'empresa' && esReclutador;

  const avatarSrc = esVistaEmpresaAdmin ? (empresa?.logo || null) : usuario.fotoPerfil;
  const avatarNombre = esVistaEmpresaAdmin ? (empresa?.razonSocial || usuario.nombre) : usuario.nombre;
  const avatarApellido = esVistaEmpresaAdmin ? '' : usuario.apellido;
  const nombrePrincipal = esVistaEmpresaAdmin ? (empresa?.razonSocial || usuario.nombre) : usuario.nombre;
  const nombreCompleto = `${usuario.nombre ?? ''} ${usuario.apellido ?? ''}`.trim();

  const rolLegible = esVistaEmpresaAdmin
    ? 'Administrador de empresa'
    : esVistaReclutador ? 'Reclutador' : (ROL_LEGIBLE[usuario.rol] ?? usuario.rol);

  const claro = tone === 'light';

  return (
    <div ref={ref} className={styles.wrap}>
      <button
        type="button"
        className={`${styles.trigger} ${claro ? styles.triggerLight : styles.triggerDark}`}
        onClick={() => { setOpen((v) => !v); onOpen?.(); }}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Menú de usuario: ${nombrePrincipal}`}
      >
        {/* El admin del sistema se identifica con el logo de SisPasantías. */}
        {usuario.rol === 'admin' ? (
          <BrandMark size={claro ? 36 : 34} className={styles.brandAvatar} />
        ) : (
          <Avatar
            src={avatarSrc}
            nombre={avatarNombre}
            apellido={avatarApellido}
            size={claro ? 'nav' : 38}
            style={claro ? undefined : { border: '2px solid rgba(255, 255, 255, 0.3)' }}
          />
        )}
        <span className={styles.identity}>
          <span className={styles.name}>
            {esVistaEmpresaAdmin ? nombrePrincipal : (claro || mostrarNombreCompleto ? nombreCompleto : nombrePrincipal)}
          </span>
          {mostrarRol && <span className={styles.role}>{rolLegible}</span>}
        </span>
        <span className={`${styles.chevron} ${open ? styles.chevronOpen : ''}`} aria-hidden="true">
          <Icon name="chevronDown" size={16} />
        </span>
      </button>

      {open && (
        <div className={styles.dropdown}>
          {/* Identidad: una sola vez, con la foto en tamaño reconocible. */}
          <div className={styles.dropdownHeader}>
            {usuario.rol === 'admin' ? (
              <BrandMark size={48} />
            ) : (
              <Avatar src={avatarSrc} nombre={avatarNombre} apellido={avatarApellido} size="card" />
            )}
            <div className={styles.dropdownIdentity}>
              <span className={styles.dropdownName}>
                {esVistaEmpresaAdmin ? (empresa?.razonSocial || 'Mi empresa') : nombreCompleto}
              </span>
              <span className={styles.dropdownInfo}>
                {esVistaReclutador && empresa?.razonSocial ? `${rolLegible} · ${empresa.razonSocial}` : rolLegible}
              </span>
              {esVistaEmpresaAdmin && (
                <span className={styles.dropdownInfo}>Responsable: {usuario.nombre} {usuario.apellido}</span>
              )}
              <span className={styles.dropdownEmail} title={usuario.email}>{usuario.email}</span>
            </div>
          </div>

          <div className={styles.dropdownDivider} />

          {links.map((l) => (
            <Link key={l.to} to={l.to} className={styles.dropdownLink} onClick={() => setOpen(false)}>
              <Icon name={l.icon} size={16} />
              {l.label}
            </Link>
          ))}

          {noLeidas > 0 && (
            <button
              type="button"
              className={styles.dropdownNotif}
              onClick={() => { setOpen(false); navigate('/notificaciones'); }}
            >
              <Icon name="bell" size={16} />
              {noLeidas} notificación{noLeidas !== 1 ? 'es' : ''} sin leer
              {prioridadAlta && <span className={styles.dropdownUrgente}>¡Urgente!</span>}
            </button>
          )}

          <button type="button" onClick={handleLogout} className={styles.dropdownLogout}>
            <Icon name="logout" size={16} />
            Cerrar sesión
          </button>
        </div>
      )}
    </div>
  );
}
