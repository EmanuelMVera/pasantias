/**
 * AuthShell.jsx — marco común de las pantallas de autenticación (login,
 * recuperar y restablecer contraseña).
 *
 * Resuelve marca (Brand, una sola aparición por pantalla), la acción de
 * regreso con destino explícito, fondo, contenedor y card. Cada página sigue
 * siendo dueña de su título y su formulario:
 *
 *   <AuthShell backTo="/" backLabel="Volver al inicio" title="Iniciar sesión" description="...">
 *     <form>…</form>
 *   </AuthShell>
 */

import Brand from '../Brand/Brand';
import BackButton from '../ui/BackButton';
import styles from './AuthShell.module.css';

export default function AuthShell({ backTo, backLabel, backShortLabel = 'Volver', title, description, children }) {
  return (
    <div className={styles.layout}>
      <header className={styles.topbar}>
        <Brand to="/" variant="compact" tone="dark" size={32} />
        {backTo && <BackButton to={backTo} label={backLabel} shortLabel={backShortLabel} />}
      </header>

      <main className={styles.main}>
        <div className={styles.card}>
          {(title || description) && (
            <div className={styles.header}>
              {title && <h1 className={styles.title}>{title}</h1>}
              {description && <p className={styles.description}>{description}</p>}
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
