import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { authService } from '../../services/auth.service';
import { calcularFortalezaPassword, PASSWORD_MIN_LENGTH, MENSAJE_PASSWORD_CORTA } from '../../utils/passwordStrength';
import AuthShell from '../../components/AuthShell/AuthShell';
import Icon from '../../components/ui/Icon';
import styles from './LoginPage.module.css';

export default function ResetPasswordPage() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (password.length < PASSWORD_MIN_LENGTH) return setError(MENSAJE_PASSWORD_CORTA);
    if (password !== confirm) return setError('Las contraseñas no coinciden.');

    setLoading(true);
    try {
      const { data } = await authService.resetPassword(token, password);
      setSuccess(data.message);
      setTimeout(() => navigate('/login'), 3000);
    } catch (err) {
      setError(err.response?.data?.message || 'Error al restablecer la contraseña.');
    } finally {
      setLoading(false);
    }
  };

  const fuerza = calcularFortalezaPassword(password);
  const describedBy = error ? 'reset-error' : undefined;

  return (
    <AuthShell
      backTo="/login"
      backLabel="Volver al inicio de sesión"
      title="Nueva contraseña"
      description={success ? undefined : 'Elegí una contraseña segura para tu cuenta.'}
    >
      {success ? (
        <div className={styles.resultado} role="status">
          <span className={`${styles.resultadoIcono} ${styles.resultadoIconoOk}`}>
            <Icon name="checkCircle" size={24} />
          </span>
          <p className={styles.resultadoTitulo}>{success}</p>
          <p className={styles.resultadoTexto}>Redirigiendo al inicio de sesión en 3 segundos...</p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className={styles.authForm}>
          {/* Nueva contraseña */}
          <div className="form-group">
            <label htmlFor="password">Nueva contraseña</label>
            <div className={styles.passwordInputWrapper}>
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={`Mínimo ${PASSWORD_MIN_LENGTH} caracteres`}
                aria-describedby={describedBy}
                required
              />
              <button
                type="button"
                className={styles.passwordToggle}
                onClick={() => setShowPassword((p) => !p)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} size={20} />
              </button>
            </div>
            {/* Indicador de fortaleza */}
            {fuerza && (
              <div className={styles.fuerza}>
                <div className={styles.fuerzaBarra} style={{ background: fuerza.color }} />
                <span className={styles.fuerzaLabel}>{fuerza.label}</span>
              </div>
            )}
          </div>

          {/* Confirmar contraseña */}
          <div className="form-group">
            <label htmlFor="confirm">Confirmar contraseña</label>
            <div className={styles.passwordInputWrapper}>
              <input
                id="confirm"
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Repetí la contraseña"
                aria-describedby={describedBy}
                required
              />
              <button
                type="button"
                className={styles.passwordToggle}
                onClick={() => setShowConfirm((p) => !p)}
                aria-label={showConfirm ? 'Ocultar confirmación' : 'Mostrar confirmación'}
              >
                <Icon name={showConfirm ? 'eyeOff' : 'eye'} size={20} />
              </button>
            </div>
          </div>

          {error && (
            <p id="reset-error" className={styles.authError} role="alert">
              <Icon name="alert" size={16} /> {error}
            </p>
          )}

          <button
            type="submit"
            className={`btn-primary ${styles.authSubmit}`}
            disabled={loading}
          >
            {loading ? 'Guardando...' : 'Restablecer contraseña'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
