import type {
  AuthPolicy,
  AuthSessionRecord,
  AuthenticatedPrincipal,
} from "@restaurant/shared";

const apiUrl = import.meta.env.VITE_API_URL;

async function request<T>(
  path: string,
  accessToken: string,
  init?: RequestInit,
): Promise<T> {
  if (!apiUrl) throw new Error("Falta configurar VITE_API_URL.");

  const response = await fetch(`${apiUrl.replace(/\/$/, "")}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });
  const body = (await response.json()) as {
    error?: string;
    message?: string;
  };
  if (!response.ok) {
    throw new Error(body.message ?? body.error ?? "No se pudo completar la solicitud.");
  }
  return body as T;
}

export const authApi = {
  registerSession(accessToken: string) {
    return request<{ ok: true }>("/api/v1/sessions/register", accessToken, {
      method: "POST",
    });
  },
  getPrincipal(accessToken: string) {
    return request<AuthenticatedPrincipal>("/api/v1/me", accessToken);
  },
  getPolicy(accessToken: string) {
    return request<AuthPolicy>("/api/v1/auth/policy", accessToken);
  },
  listSessions(accessToken: string) {
    return request<{ sessions: AuthSessionRecord[] }>(
      "/api/v1/sessions",
      accessToken,
    );
  },
  revokeSession(accessToken: string, sessionId: string) {
    return request<{ ok: true }>(
      `/api/v1/sessions/${encodeURIComponent(sessionId)}/revoke`,
      accessToken,
      { method: "POST" },
    );
  },
  revokeCurrentSession(accessToken: string) {
    return request<{ ok: true }>(
      "/api/v1/sessions/current/revoke",
      accessToken,
      { method: "POST" },
    );
  },
};
