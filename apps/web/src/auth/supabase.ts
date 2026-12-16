import { createClient, type SupportedStorage } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const apiUrl = import.meta.env.VITE_API_URL;

export const authConfigurationError =
  !supabaseUrl || !supabaseAnonKey || !apiUrl
    ? "Configura VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY y VITE_API_URL para habilitar la autenticación."
    : null;

function createSessionStorage(): SupportedStorage {
  const trustedUntilKey = "restaurant-platform.trusted-device-until";

  return {
    getItem(key) {
      const persistent = window.localStorage.getItem(key);
      if (persistent) {
        try {
          const record = JSON.parse(persistent) as {
            value: string;
            expiresAt: number;
          };
          if (record.expiresAt > Date.now()) return record.value;
          window.localStorage.removeItem(key);
          window.localStorage.removeItem(trustedUntilKey);
        } catch {
          window.localStorage.removeItem(key);
        }
      }
      return window.sessionStorage.getItem(key);
    },
    setItem(key, value) {
      const trustedUntil = Number(
        window.localStorage.getItem(trustedUntilKey) ?? 0,
      );
      if (trustedUntil > Date.now()) {
        window.localStorage.setItem(
          key,
          JSON.stringify({ value, expiresAt: trustedUntil }),
        );
        window.sessionStorage.removeItem(key);
      } else {
        window.sessionStorage.setItem(key, value);
        window.localStorage.removeItem(key);
      }
    },
    removeItem(key) {
      window.localStorage.removeItem(key);
      window.sessionStorage.removeItem(key);
    },
  };
}

export const supabase = authConfigurationError
  ? null
  : createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        storage: createSessionStorage(),
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });

export function trustThisDeviceForThirtyDays(): void {
  const trustedUntil = Date.now() + 30 * 24 * 60 * 60 * 1000;
  window.localStorage.setItem(
    "restaurant-platform.trusted-device-until",
    String(trustedUntil),
  );
  moveStoredSessions(window.sessionStorage, window.localStorage, trustedUntil);
}

export function isTrustedDeviceForThirtyDays(): boolean {
  const trustedUntil = Number(
    window.localStorage.getItem("restaurant-platform.trusted-device-until") ?? 0,
  );
  return trustedUntil > Date.now();
}

export function forgetTrustedDevice(): void {
  window.localStorage.removeItem("restaurant-platform.trusted-device-until");
  moveStoredSessions(window.localStorage, window.sessionStorage);
}

function moveStoredSessions(
  from: Storage,
  to: Storage,
  expiresAt?: number,
): void {
  for (let index = from.length - 1; index >= 0; index -= 1) {
    const key = from.key(index);
    if (!key?.startsWith("sb-")) continue;
    const stored = from.getItem(key);
    if (stored === null) continue;
    if (expiresAt) {
      to.setItem(key, JSON.stringify({ value: stored, expiresAt }));
    } else {
      try {
        const record = JSON.parse(stored) as { value?: string };
        if (record.value) to.setItem(key, record.value);
      } catch {
        to.setItem(key, stored);
      }
    }
    from.removeItem(key);
  }
}
