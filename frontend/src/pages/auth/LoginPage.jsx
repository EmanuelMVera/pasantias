import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { getRutaInicio } from '../../utils/rutas';
import { demoService } from '../../services/demo.service';
import AuthShell from '../../components/AuthShell/AuthShell';
import Icon from '../../components/ui/Icon';
import styles from './LoginPage.module.css';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '', remember: false, });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // "Recordarme" controla dos cosas: la sesión persistente (el backend emite una
  // cookie de 7 días en vez de una de sesión del navegador) y, por comodidad,
  // recordar el email en este equipo. Si hay un email guardado, se autocompleta
  // y el checkbox arranca marcado.
  useEffect(() => {
    const savedEmail = localStorage.getItem('rememberedEmail');
    if (savedEmail) {
      setForm((prev) => ({
        ...prev,
        email: savedEmail,
        remember: true, // También marcamos el checkbox para que sepa que está activo
      }));
    }
  }, []);

  // Credenciales de demo para la presentación. Al hacer clic se autocompleta
  // el formulario (misma contraseña para las 3 cuentas del escenario demo).
  // No es secreta: es la contraseña deliberadamente pública de esas 3 cuentas
  // ficticias, mostrada en esta misma UI.
  const DEMO_PASSWORD = 'Demo1234!';

  // El bloque de demo NUNCA afirma que las cuentas existen si el escenario no
  // fue cargado: se consulta el estado real de la base (GET /api/demo/status,
  // fuente de verdad = seedPresentacion.js) en vez de mostrar una lista
  // hardcodeada. Si el chequeo falla, se trata como "no disponible" (fail-closed).
  const [demoInfo, setDemoInfo] = useState({ enabled: false, accounts: [] });
  useEffect(() => {
    let cancelado = false;
    demoService.getStatus()
      .then(({ data }) => {
        if (!cancelado) setDemoInfo({ enabled: !!data.enabled, accounts: data.accounts || [] });
      })
      .catch(() => {
        if (!cancelado) setDemoInfo({ enabled: false, accounts: [] });
      });
    return () => { cancelado = true; };
  }, []);

  const usarCuentaDemo = (email) => {
    setForm((prev) => ({ ...prev, email, password: DEMO_PASSWORD }));
    setError('');
  };

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;

    setForm((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const usuario = await login(form.email, form.password, form.remember);

      // Recordar (o dejar de recordar) el email en este equipo.
      if (form.remember) {
        localStorage.setItem('rememberedEmail', form.email);
      } else {
        localStorage.removeItem('rememberedEmail');
      }

      navigate(getRutaInicio(usuario.rol), { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || 'Error al iniciar sesión.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell backTo="/" backLabel="Volver al inicio" title="Iniciar sesión" description="Accedé a tu cuenta">
      <form onSubmit={handleSubmit} className={styles.authForm}>
        <div className="form-group">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            name="email"
            autoComplete="email"
            value={form.email}
            onChange={handleChange}
            aria-describedby={error ? 'login-error' : undefined}
            required
          />
        </div>

        <div className="form-group">
          <label htmlFor="password">Contraseña</label>
          <div className={styles.passwordInputWrapper}>
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              name="password"
              autoComplete="current-password"
              value={form.password}
              onChange={handleChange}
              aria-describedby={error ? 'login-error' : undefined}
              required
            />
            <button
              type="button"
              className={styles.passwordToggle}
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            >
              <Icon name={showPassword ? 'eyeOff' : 'eye'} size={20} />
            </button>
          </div>
        </div>

        <div className={styles.authOptions}>
          <label className={styles.rememberCheckbox}>
            <input
              type="checkbox"
              name="remember"
              checked={form.remember}
              onChange={handleChange}
            />
            <span>Recordarme</span>
          </label>

          <Link to="/forgot-password" className={styles.forgotLink}>
            ¿Olvidaste tu contraseña?
          </Link>
        </div>

        {error && (
          <p id="login-error" className={styles.authError} role="alert">
            <Icon name="alert" size={16} /> {error}
          </p>
        )}

        <button
          type="submit"
          className={`btn-primary ${styles.authSubmit}`}
          disabled={loading}
        >
          {loading ? 'Ingresando...' : 'Ingresar'}
        </button>
      </form>

      <p className={styles.authLink}>
        ¿No tenés cuenta? <Link to="/registro-empresa">Registrar empresa</Link>
      </p>

      {/* Acceso de demostración — secundario y plegado; solo se muestra si el
          escenario está realmente cargado en esta base. */}
      {demoInfo.enabled && demoInfo.accounts.length > 0 && (
        <details className={styles.demoBox}>
          <summary className={styles.demoSummary}>
            Acceso de demostración
            <span className={styles.demoChevron} aria-hidden="true"><Icon name="chevronDown" size={16} /></span>
          </summary>
          <ul className={styles.demoList}>
            {demoInfo.accounts.map((c) => (
              <li key={c.email}>
                <button
                  type="button"
                  className={styles.demoItem}
                  onClick={() => usarCuentaDemo(c.email)}
                  title="Usar esta cuenta"
                >
                  <span className={styles.demoRol}>{c.rol}</span>
                  <span className={styles.demoEmail}>{c.email}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className={styles.demoBoxHint}>
            Contraseña para las 3: <code>{DEMO_PASSWORD}</code>. Datos ficticios para recorrer los distintos roles.
          </p>
        </details>
      )}
    </AuthShell>
  );
}
