import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Session } from "@supabase/supabase-js";
import { authApi } from "./api";
import { authConfigurationError, supabase } from "./supabase";

interface AuthContextValue {
  session: Session | null;
  loading: boolean;
  configurationError: string | null;
  sessionError: string | null;
  refreshSessionRegistration: (session: Session) => Promise<void>;
  signOut: (options?: { serverRevoke?: boolean }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;
    const subscription = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setLoading(false);
      if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED") && nextSession) {
        void authApi
          .registerSession(nextSession.access_token)
          .then(() => setSessionError(null))
          .catch((error: unknown) =>
            setSessionError(
              error instanceof Error ? error.message : "No se pudo registrar la sesión.",
            ),
          );
      }
    });

    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setSessionError(error.message);
        setSession(data.session);
        setLoading(false);
        if (data.session) {
          void authApi
            .registerSession(data.session.access_token)
            .then(() => setSessionError(null))
            .catch((registrationError: unknown) =>
              setSessionError(
                registrationError instanceof Error
                  ? registrationError.message
                  : "No se pudo validar la sesión.",
              ),
            );
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        setSessionError(
          error instanceof Error ? error.message : "No se pudo recuperar la sesión.",
        );
        setLoading(false);
      });

    return () => {
      active = false;
      subscription.data.subscription.unsubscribe();
    };
  }, []);

  const refreshSessionRegistration = useCallback(async (nextSession: Session) => {
    await authApi.registerSession(nextSession.access_token);
    setSessionError(null);
  }, []);

  const signOut = useCallback(async ({ serverRevoke = true } = {}) => {
    if (!supabase) return;
    let revokeError: unknown;
    if (serverRevoke && session) {
      try {
        await authApi.revokeCurrentSession(session.access_token);
      } catch (error) {
        revokeError = error;
      }
    }
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) throw error;
    if (revokeError) {
      throw new Error(
        "La sesión local se cerró, pero no se pudo confirmar su revocación en el servidor.",
      );
    }
  }, [session]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      loading,
      configurationError: authConfigurationError,
      sessionError,
      refreshSessionRegistration,
      signOut,
    }),
    [loading, refreshSessionRegistration, session, sessionError, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth debe usarse dentro de AuthProvider.");
  return value;
}
