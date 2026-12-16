import {
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import type { AuthSessionRecord, AuthenticatedPrincipal } from "@restaurant/shared";
import { authApi } from "../auth/api";
import { useAuth } from "../auth/AuthProvider";
import {
  forgetTrustedDevice,
  isTrustedDeviceForThirtyDays,
  supabase,
  trustThisDeviceForThirtyDays,
} from "../auth/supabase";

function Layout({
  children,
  eyebrow = "ACCESO SEGURO",
}: {
  children: ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="auth-page">
      <header className="topbar">
        <Link className="brand" to="/login" aria-label="Restaurant Platform, inicio">
          <span className="brand-mark">RP</span>
          <span>Restaurant Platform</span>
        </Link>
        <a className="support-link" href="mailto:soporte@restaurantplatform.com">
          Soporte
        </a>
      </header>
      <main className="auth-main">
        <section className="auth-card">
          <p className="eyebrow">{eyebrow}</p>
          {children}
        </section>
      </main>
      <footer className="footer">
        <span>© {new Date().getFullYear()} Restaurant Platform</span>
        <nav aria-label="Enlaces legales">
          <a href="#privacidad">Privacidad</a>
          <a href="#terminos">Términos</a>
          <a href="mailto:soporte@restaurantplatform.com">Soporte</a>
        </nav>
      </footer>
    </div>
  );
}

function Message({
  children,
  kind = "error",
}: {
  children: ReactNode;
  kind?: "error" | "success" | "info";
}) {
  return (
    <div className={`message message-${kind}`} role="status">
      {children}
    </div>
  );
}

function SubmitButton({
  children,
  busy,
}: {
  children: ReactNode;
  busy: boolean;
}) {
  return (
    <button className="button button-primary" type="submit" disabled={busy}>
      {busy ? "Procesando…" : children}
      {!busy && <span aria-hidden="true">→</span>}
    </button>
  );
}

function authClient() {
  if (!supabase) throw new Error("La autenticación no está configurada.");
  return supabase;
}

function isRateLimitError(error: { status?: number; code?: string; message: string }) {
  return (
    error.status === 429 ||
    error.code?.includes("rate_limit") === true ||
    error.message.toLowerCase().includes("rate limit") ||
    error.message.toLowerCase().includes("too many requests")
  );
}

export function ConfigurationPage({ message }: { message: string }) {
  return (
    <Layout eyebrow="CONFIGURACIÓN PENDIENTE">
      <h1>Conecta el proveedor de identidad</h1>
      <p className="muted">{message}</p>
      <p className="hint">
        Copia <code>apps/web/.env.example</code> a <code>apps/web/.env.local</code> y
        completa las variables de tu proyecto Supabase.
      </p>
    </Layout>
  );
}

export function LoginPage() {
  const { session, loading, sessionError } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (session && !loading) navigate("/mfa", { replace: true });
  }, [loading, navigate, session]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    try {
      if (remember) {
        trustThisDeviceForThirtyDays();
      } else {
        forgetTrustedDevice();
      }
      const { error } = await authClient().auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        if (isRateLimitError(error)) {
          navigate("/locked", { replace: true });
          return;
        }
        if (error.message.toLowerCase().includes("email not confirmed")) {
          navigate("/verify-email", { state: { email: email.trim() } });
          return;
        }
        setErrorMessage("No se pudo iniciar sesión. Revisa tus credenciales e inténtalo de nuevo.");
        return;
      }
      navigate("/mfa", { replace: true });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "No se pudo iniciar sesión.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Layout>
      <h1>Iniciar sesión</h1>
      <p className="muted">Accede a tu centro de control de restaurantes.</p>
      {sessionError && <Message>{sessionError}</Message>}
      {errorMessage && <Message>{errorMessage}</Message>}
      <form className="form" onSubmit={submit}>
        <label htmlFor="email">Correo electrónico</label>
        <input
          autoComplete="username"
          id="email"
          name="email"
          onChange={(event) => setEmail(event.target.value)}
          placeholder="admin@restaurante.com"
          required
          type="email"
          value={email}
        />
        <label htmlFor="password">Contraseña</label>
        <input
          autoComplete="current-password"
          id="password"
          name="password"
          onChange={(event) => setPassword(event.target.value)}
          required
          type="password"
          value={password}
        />
        <div className="form-row">
          <label className="check-label">
            <input
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
              type="checkbox"
            />
            Recordar este dispositivo por 30 días
          </label>
          <Link to="/password-recovery">¿Olvidaste tu contraseña?</Link>
        </div>
        <SubmitButton busy={busy}>Iniciar sesión</SubmitButton>
      </form>
      <p className="hint">Las cuentas administrativas solo se crean mediante invitación.</p>
    </Layout>
  );
}

export function PasswordRecoveryPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    try {
      const { error } = await authClient().auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/auth/callback?next=/password-update`,
      });
      if (error) {
        if (isRateLimitError(error)) {
          navigate("/locked", { replace: true });
          return;
        }
        throw error;
      }
      setSent(true);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "No se pudo enviar el enlace.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Layout>
      <h1>{sent ? "Revisa tu correo" : "Recuperar contraseña"}</h1>
      {sent ? (
        <>
          <p className="muted">
            Si existe una cuenta asociada, enviaremos instrucciones para restablecer la
            contraseña a <strong>{email}</strong>.
          </p>
          <Message kind="success">Solicitud procesada. Revisa también la carpeta de spam.</Message>
          <button className="button button-secondary" onClick={() => setSent(false)} type="button">
            Reenviar instrucciones
          </button>
        </>
      ) : (
        <>
          <p className="muted">
            Ingresa el correo asociado a tu cuenta y te enviaremos un enlace de recuperación.
          </p>
          {errorMessage && <Message>{errorMessage}</Message>}
          <form className="form" onSubmit={submit}>
            <label htmlFor="recovery-email">Correo electrónico</label>
            <input
              autoComplete="email"
              id="recovery-email"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="chef@restaurante.com"
              required
              type="email"
              value={email}
            />
            <SubmitButton busy={busy}>Enviar instrucciones</SubmitButton>
          </form>
        </>
      )}
      <Link className="back-link" to="/login">← Volver al inicio de sesión</Link>
    </Layout>
  );
}

export function VerifyEmailPage() {
  const location = useLocation();
  const initialEmail =
    (location.state as { email?: string } | null)?.email ?? "";
  const [email, setEmail] = useState(initialEmail);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    try {
      const { error } = await authClient().auth.resend({
        type: "signup",
        email: email.trim(),
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (error) {
        if (isRateLimitError(error)) {
          setErrorMessage("Se alcanzó el límite de solicitudes. Inténtalo más tarde.");
          return;
        }
        throw error;
      }
      setMessage("Si la cuenta puede verificarse, recibirás un nuevo correo con instrucciones.");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "No se pudo reenviar el correo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Layout>
      <h1>Verifica tu correo electrónico</h1>
      <p className="muted">
        Confirma tu dirección desde el enlace enviado a tu correo antes de iniciar sesión.
      </p>
      {message && <Message kind="success">{message}</Message>}
      {errorMessage && <Message>{errorMessage}</Message>}
      <form className="form" onSubmit={submit}>
        <label htmlFor="verify-email">Correo electrónico</label>
        <input
          autoComplete="email"
          id="verify-email"
          onChange={(event) => setEmail(event.target.value)}
          required
          type="email"
          value={email}
        />
        <SubmitButton busy={busy}>Reenviar instrucciones</SubmitButton>
      </form>
      <Link className="back-link" to="/login">← Volver al inicio de sesión</Link>
    </Layout>
  );
}

export function AuthCallbackPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function finishCallback() {
      const client = authClient();
      const query = new URLSearchParams(location.search);
      const next = query.get("next");
      const tokenHash = query.get("token_hash");
      const type = query.get("type");
      let error: Error | null = null;
      if (tokenHash && (type === "email" || type === "recovery" || type === "invite")) {
        const result = await client.auth.verifyOtp({
          token_hash: tokenHash,
          type,
        });
        error = result.error;
      } else {
        const code = query.get("code");
        if (!code) {
          error = new Error("El enlace de autenticación no contiene un código válido.");
        } else {
          const result = await client.auth.exchangeCodeForSession(code);
          error = result.error;
        }
      }
      if (!active) return;
      if (error) {
        setErrorMessage(error.message);
        return;
      }
      navigate(next === "/password-update" ? next : "/mfa", { replace: true });
    }
    void finishCallback().catch((error: unknown) => {
      if (active) {
        setErrorMessage(error instanceof Error ? error.message : "No se pudo validar el enlace.");
      }
    });
    return () => {
      active = false;
    };
  }, [location.search, navigate]);

  return (
    <Layout>
      <h1>Validando enlace seguro</h1>
      {errorMessage ? (
        <>
          <Message>{errorMessage}</Message>
          <Link className="back-link" to="/login">Volver a iniciar sesión</Link>
        </>
      ) : (
        <p className="muted">Estamos verificando tu identidad…</p>
      )}
    </Layout>
  );
}

export function PasswordUpdatePage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!session) return <Navigate to="/login" replace />;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirmation) {
      setErrorMessage("Las contraseñas no coinciden.");
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    try {
      const { error } = await authClient().auth.updateUser({ password });
      if (error) throw error;
      navigate("/mfa", { replace: true });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "No se pudo actualizar la contraseña.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Layout>
      <h1>Define una nueva contraseña</h1>
      <p className="muted">Elige una contraseña segura que no uses en otros servicios.</p>
      {errorMessage && <Message>{errorMessage}</Message>}
      <form className="form" onSubmit={submit}>
        <label htmlFor="new-password">Nueva contraseña</label>
        <input
          autoComplete="new-password"
          id="new-password"
          minLength={12}
          onChange={(event) => setPassword(event.target.value)}
          required
          type="password"
          value={password}
        />
        <label htmlFor="confirm-password">Confirma la contraseña</label>
        <input
          autoComplete="new-password"
          id="confirm-password"
          onChange={(event) => setConfirmation(event.target.value)}
          required
          type="password"
          value={confirmation}
        />
        <SubmitButton busy={busy}>Actualizar contraseña</SubmitButton>
      </form>
    </Layout>
  );
}

export function MfaPage() {
  const { session, loading, refreshSessionRegistration } = useAuth();
  const navigate = useNavigate();
  const [factorId, setFactorId] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [setupRequired, setSetupRequired] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(isTrustedDeviceForThirtyDays);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [initializing, setInitializing] = useState(true);

  useEffect(() => {
    if (!session || loading) {
      if (!loading && !session) navigate("/login", { replace: true });
      return;
    }
    const activeSession = session;
    let active = true;
    async function inspectFactors() {
      try {
        const client = authClient();
        await authApi.registerSession(activeSession.access_token);
        const policy = await authApi.getPolicy(activeSession.access_token);
        if (!policy.mfa_required) {
          navigate("/account", { replace: true });
          return;
        }
        const { data: assurance, error: assuranceError } =
          await client.auth.mfa.getAuthenticatorAssuranceLevel();
        if (assuranceError) throw assuranceError;
        if (assurance.currentLevel === "aal2") {
          await refreshSessionRegistration(activeSession);
          navigate("/account", { replace: true });
          return;
        }
        const { data, error } = await client.auth.mfa.listFactors();
        if (error) throw error;
        const verified = data.totp.find((factor) => factor.status === "verified");
        if (verified) {
          setFactorId(verified.id);
        } else {
          const pending = data.all.find(
            (factor) =>
              factor.factor_type === "totp" && factor.status === "unverified",
          );
          if (pending) {
            const { error: unenrollError } = await client.auth.mfa.unenroll({
              factorId: pending.id,
            });
            if (unenrollError) throw unenrollError;
          }
          const { data: enrollment, error: enrollmentError } =
            await client.auth.mfa.enroll({
              factorType: "totp",
              friendlyName: "Restaurant Platform",
            });
          if (enrollmentError) throw enrollmentError;
          setFactorId(enrollment.id);
          setSecret(enrollment.totp.secret);
          setSetupRequired(true);
        }
      } catch (error) {
        if (active) {
          setErrorMessage(error instanceof Error ? error.message : "No se pudo preparar MFA.");
        }
      } finally {
        if (active) setInitializing(false);
      }
    }
    void inspectFactors();
    return () => {
      active = false;
    };
  }, [loading, navigate, refreshSessionRegistration, session]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    try {
      const client = authClient();
      const { data: challenge, error: challengeError } =
        await client.auth.mfa.challenge({ factorId });
      if (challengeError) throw challengeError;
      const { error } = await client.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code: code.replace(/\s/g, ""),
      });
      if (error) throw error;
      if (rememberDevice) trustThisDeviceForThirtyDays();
      else forgetTrustedDevice();
      const { data: updated, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw sessionError;
      if (!updated.session) throw new Error("La sesión expiró. Inicia sesión de nuevo.");
      await refreshSessionRegistration(updated.session);
      navigate("/account", { replace: true });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "No se pudo verificar el código.");
    } finally {
      setBusy(false);
    }
  }

  if (!session && !loading) return <Navigate to="/login" replace />;
  return (
    <Layout eyebrow="VERIFICACIÓN DE IDENTIDAD">
      <h1>{setupRequired ? "Configura la verificación en dos pasos" : "Verificación en dos pasos"}</h1>
      <p className="muted">
        {setupRequired
          ? "Añade esta cuenta a una aplicación autenticadora y confirma el código generado."
          : "Ingresa el código de 6 dígitos de tu aplicación autenticadora."}
      </p>
      {initializing && <p className="muted">Preparando verificación…</p>}
      {setupRequired && secret && (
        <div className="secret-panel">
          <span>Clave de configuración</span>
          <code>{secret}</code>
          <small>Guárdala en tu aplicación autenticadora. No la compartas.</small>
        </div>
      )}
      {errorMessage && <Message>{errorMessage}</Message>}
      {!initializing && (
        <form className="form" onSubmit={submit}>
          <label htmlFor="mfa-code">Código de verificación</label>
          <input
            autoComplete="one-time-code"
            autoFocus
            id="mfa-code"
            inputMode="numeric"
            maxLength={8}
            onChange={(event) => setCode(event.target.value)}
            pattern="[0-9 ]{6,8}"
            placeholder="000000"
            required
            value={code}
          />
          <label className="check-label">
            <input
              checked={rememberDevice}
              onChange={(event) => setRememberDevice(event.target.checked)}
              type="checkbox"
            />
            Confiar en este dispositivo durante 30 días
          </label>
          <SubmitButton busy={busy}>
            {setupRequired ? "Activar y continuar" : "Verificar y continuar"}
          </SubmitButton>
        </form>
      )}
      <Link className="back-link" to="/login">← Volver al inicio de sesión</Link>
    </Layout>
  );
}

export function LockedPage() {
  return (
    <Layout eyebrow="ALERTA DE SEGURIDAD">
      <div className="lock-icon" aria-hidden="true">!</div>
      <h1>Espera antes de volver a intentarlo</h1>
      <p className="muted">
        El proveedor de identidad limitó temporalmente las solicitudes por actividad
        inusual. Para proteger tu cuenta, no mostramos detalles que puedan revelar su estado.
      </p>
      <Message kind="info">
        Inténtalo más tarde o contacta al administrador de la plataforma si el problema continúa.
      </Message>
      <a className="button button-secondary" href="mailto:soporte@restaurantplatform.com">
        Contactar a soporte
      </a>
      <Link className="back-link" to="/login">← Volver al inicio de sesión</Link>
    </Layout>
  );
}

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { session, loading, sessionError } = useAuth();
  const [principal, setPrincipal] = useState<AuthenticatedPrincipal | null>(null);
  const [checking, setChecking] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!session) {
      setChecking(false);
      return;
    }
    let active = true;
    void authApi
      .getPrincipal(session.access_token)
      .then((result) => {
        if (active) setPrincipal(result);
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message = error instanceof Error ? error.message : "Acceso denegado.";
        if (message.toLowerCase().includes("mfa")) {
          window.location.assign("/mfa");
          return;
        }
        setErrorMessage(message);
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [session]);

  if (loading || checking) return <main className="loading">Validando acceso seguro…</main>;
  if (!session) return <Navigate to="/login" replace />;
  if (sessionError || errorMessage) {
    return (
      <Layout eyebrow="ACCESO NO DISPONIBLE">
        <h1>No se pudo validar tu cuenta</h1>
        <Message>{errorMessage ?? sessionError}</Message>
        <Link className="back-link" to="/login">Volver a iniciar sesión</Link>
      </Layout>
    );
  }
  if (!principal) return <main className="loading">Validando cuenta…</main>;
  return <>{children}</>;
}

export function AccountPage() {
  const { session, signOut } = useAuth();
  const [sessions, setSessions] = useState<AuthSessionRecord[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [principal, setPrincipal] = useState<AuthenticatedPrincipal | null>(null);
  const currentSessionId = session?.access_token
    ? decodeSessionId(session.access_token)
    : null;

  async function loadSessions() {
    if (!session) return;
    try {
      const [result, me] = await Promise.all([
        authApi.listSessions(session.access_token),
        authApi.getPrincipal(session.access_token),
      ]);
      setSessions(result.sessions);
      setPrincipal(me);
      setErrorMessage(null);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "No se pudieron cargar las sesiones.");
    }
  }

  useEffect(() => {
    void loadSessions();
  }, [session]);

  async function revoke(sessionId: string) {
    if (!session) return;
    setBusyId(sessionId);
    setErrorMessage(null);
    try {
      await authApi.revokeSession(session.access_token, sessionId);
      if (sessionId === currentSessionId) {
        await signOut({ serverRevoke: false });
        return;
      }
      await loadSessions();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "No se pudo revocar la sesión.");
    } finally {
      setBusyId(null);
    }
  }

  async function logout() {
    try {
      await signOut();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "No se pudo cerrar la sesión.");
    }
  }

  return (
    <div className="account-page">
      <header className="topbar">
        <Link className="brand" to="/account">
          <span className="brand-mark">RP</span>
          <span>Restaurant Platform</span>
        </Link>
        <button className="button button-secondary button-small" onClick={logout} type="button">
          Cerrar sesión
        </button>
      </header>
      <main className="account-main">
        <p className="eyebrow">SESIÓN SEGURA</p>
        <h1>Tu cuenta</h1>
        <p className="muted">{principal?.email ?? session?.user.email}</p>
        <section className="account-card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">SEGURIDAD</p>
              <h2>Sesiones activas</h2>
            </div>
            <button className="button button-secondary button-small" onClick={() => void loadSessions()} type="button">
              Actualizar
            </button>
          </div>
          <p className="muted">Revoca cualquier sesión que ya no reconozcas.</p>
          {errorMessage && <Message>{errorMessage}</Message>}
          {sessions.length === 0 ? (
            <p className="hint">No hay otras sesiones activas.</p>
          ) : (
            <ul className="session-list">
              {sessions.map((item) => (
                <li key={item.session_id}>
                  <div>
                    <strong>{item.session_id === currentSessionId ? "Este dispositivo" : item.device_label || "Dispositivo"}</strong>
                    <span>Última actividad: {new Date(item.last_seen_at).toLocaleString("es")}</span>
                  </div>
                  <button
                    className="text-button"
                    disabled={busyId === item.session_id}
                    onClick={() => void revoke(item.session_id)}
                    type="button"
                  >
                    {busyId === item.session_id ? "Revocando…" : "Revocar"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}

function decodeSessionId(token: string): string | null {
  try {
    const encoded = token.split(".")[1];
    if (!encoded) return null;
    const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(normalized)) as { session_id?: string };
    return payload.session_id ?? null;
  } catch {
    return null;
  }
}
