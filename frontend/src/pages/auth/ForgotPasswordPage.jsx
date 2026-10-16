import { useState } from 'react';
import { Link } from 'react-router-dom';
import { authService } from '../../services/auth.service';
import AuthShell from '../../components/AuthShell/AuthShell';
import Icon from '../../components/ui/Icon';
import styles from './LoginPage.module.css';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [devToken, setDevToken] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    setDevToken('');
    setLoading(true);
    try {
      const { data } = await authService.forgotPassword(email);
      setMsg(data.message);
      if (data.devToken) setDevToken(data.devToken);
    } catch (err) {
      setError(err.response?.data?.message || 'Error al procesar la solicitud.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      backTo="/login"
      backLabel="Volver al inicio de sesión"
      title="Recuperar contraseña"
      description={msg ? undefined : 'Ingresá tu email y te enviaremos un link para restablecer tu contraseña.'}
    >
      {!msg ? (
        <form onSubmit={handleSubmit} className={styles.authForm}>
          <div className="form-group">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@email.com"
              aria-describedby={error ? 'forgot-error' : undefined}
              required
            />
          </div>

          {error && (
            <p id="forgot-error" className={styles.authError} role="alert">
              <Icon name="alert" size={16} /> {error}
            </p>
          )}

          <button
            type="submit"
            className={`btn-primary ${styles.authSubmit}`}
            disabled={loading}
          >
            {loading ? 'Enviando...' : 'Enviar instrucciones'}
          </button>
        </form>
      ) : (
        <div className={styles.resultado} role="status">
          <span className={`${styles.resultadoIcono} ${styles.resultadoIconoInfo}`}>
            <Icon name="mail" size={24} />
          </span>
          <p className={styles.resultadoTitulo}>Revisá tu correo</p>
          <p className={styles.resultadoTexto}>{msg}</p>

          {/* Solo en desarrollo cuando no hay email configurado */}
          {devToken && (
            <Link to={`/reset-password/${devToken}`} className={`btn-primary ${styles.resultadoAccion}`}>
              Ir a restablecer contraseña
            </Link>
          )}
        </div>
      )}
    </AuthShell>
  );
}
