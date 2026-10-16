import Avatar from '../Avatar/Avatar';
import { displayNombre, displayAvatarProps, formatHora } from '../../utils/chatDisplay';
import styles from './ConversacionItem.module.css';

/**
 * Card de conversación en el panel lateral.
 * El backend devuelve: { usuario: {id, nombre, apellido, ...}, ultimoMensaje: {...}, noLeidos: N }
 */
export default function ConversacionItem({ conv, activo, onClick }) {
  const noLeidos = conv.noLeidos ?? 0;
  return (
    <div
      className={`${styles.convItem} ${activo ? styles.convActivo : ''}`}
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onClick()}
    >
      <Avatar
        {...displayAvatarProps(conv.usuario)}
        size="list"
        // En la conversación activa (fondo primario) las iniciales van en un
        // círculo translúcido: blanco sobre blanco quedaban invisibles.
        color={activo ? 'rgba(255, 255, 255, 0.22)' : undefined}
        style={activo ? { boxShadow: 'inset 0 0 0 2px rgba(255, 255, 255, 0.6)' } : undefined}
      />
      <div className={styles.convInfo}>
        <div className={styles.convNombreRow}>
          <strong className={styles.convNombre}>
            {displayNombre(conv.usuario)}
          </strong>
          <span className={styles.convHora}>
            {formatHora(conv.ultimoMensaje?.createdAt)}
          </span>
        </div>
        <div className={styles.convPreviewRow}>
          <span className={styles.convPreview}>
            {conv.ultimoMensaje?.mensaje ?? 'Sin mensajes'}
          </span>
          {noLeidos > 0 && (
            <span className={styles.convBadge}>{noLeidos}</span>
          )}
        </div>
      </div>
    </div>
  );
}
