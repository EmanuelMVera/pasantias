/**
 * BackButton.jsx — acción "volver" estándar: ghost, ícono + texto.
 *
 *   <BackButton to="/" label="Volver al inicio" />            → <Link> a destino fijo
 *   <BackButton onClick={() => navigate(-1)} />               → <button> (historial)
 *   <BackButton to="/login" label="Volver al inicio de sesión" shortLabel="Volver" />
 *
 * Preferir `to` cuando el destino es predecible (páginas públicas): navigate(-1)
 * puede sacar al usuario del sitio. `shortLabel` se muestra en pantallas chicas
 * (≤480px); el nombre accesible es siempre `label`.
 */

import { Link } from 'react-router-dom';
import Icon from './Icon';
import styles from './BackButton.module.css';

export default function BackButton({ to, onClick, label = 'Volver', shortLabel, className = '' }) {
  const clases = `${styles.back} ${className}`.trim();
  const contenido = (
    <>
      <Icon name="arrowLeft" size={18} />
      {shortLabel ? (
        <>
          <span className={styles.labelLong}>{label}</span>
          <span className={styles.labelShort} aria-hidden="true">{shortLabel}</span>
        </>
      ) : (
        <span>{label}</span>
      )}
    </>
  );

  return to ? (
    <Link to={to} className={clases} aria-label={label} onClick={onClick}>{contenido}</Link>
  ) : (
    <button type="button" className={clases} aria-label={label} onClick={onClick}>{contenido}</button>
  );
}
