interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  CORS_ORIGINS: string;
}

interface AuthUser {
  id: string;
  email?: string;
}

interface JwtClaims {
  sub?: string;
  session_id?: string;
  aal?: string;
  exp?: number;
}

interface SecurityProfile {
  account_status: "active" | "inactive" | "suspended";
  mfa_required: boolean;
}

interface AuthContext {
  user: AuthUser;
  claims: JwtClaims;
  sessionId: string;
  profile: SecurityProfile;
}

interface SessionRow {
  session_id: string;
  user_id: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  user_agent: string | null;
  revoked_at: string | null;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const jsonHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin");
    const corsHeaders = makeCorsHeaders(origin, env.CORS_ORIGINS);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    try {
      const url = new URL(request.url);
      let response: Response;
      if (request.method === "GET" && url.pathname === "/api/v1/health") {
        response = json({ status: "ok" });
      } else if (
        request.method === "POST" &&
        url.pathname === "/api/v1/sessions/register"
      ) {
        response = await registerSession(request, env);
      } else if (
        request.method === "POST" &&
        url.pathname === "/api/v1/sessions/current/revoke"
      ) {
        response = await revokeCurrentSession(request, env);
      } else if (
        request.method === "GET" &&
        url.pathname === "/api/v1/me"
      ) {
        response = await getPrincipal(request, env);
      } else if (
        request.method === "GET" &&
        url.pathname === "/api/v1/auth/policy"
      ) {
        response = await getAuthPolicy(request, env);
      } else if (
        request.method === "GET" &&
        url.pathname === "/api/v1/sessions"
      ) {
        response = await listSessions(request, env);
      } else {
        const revokeMatch = url.pathname.match(
          /^\/api\/v1\/sessions\/([0-9a-f-]{36})\/revoke$/,
        );
        if (request.method === "POST" && revokeMatch) {
          response = await revokeSession(request, env, revokeMatch[1]);
        } else {
          response = json({ error: "not_found", message: "Ruta no encontrada." }, 404);
        }
      }

      return withCors(response, corsHeaders);
    } catch (error) {
      if (error instanceof HttpError) {
        return withCors(
          json({ error: error.code, message: error.message }, error.status),
          corsHeaders,
        );
      }
      console.error("Unhandled API error", error);
      return withCors(
        json(
          { error: "internal_error", message: "No se pudo completar la solicitud." },
          500,
        ),
        corsHeaders,
      );
    }
  },
};

async function getPrincipal(request: Request, env: Env): Promise<Response> {
  const context = await authorize(request, env, true);
  return json({
    id: context.user.id,
    email: context.user.email ?? null,
    account_status: context.profile.account_status,
    mfa_required: context.profile.mfa_required,
    assurance_level: context.claims.aal ?? "aal1",
  });
}

async function getAuthPolicy(request: Request, env: Env): Promise<Response> {
  const context = await authorize(request, env, false);
  return json({
    mfa_required: context.profile.mfa_required,
    assurance_level: context.claims.aal ?? "aal1",
  });
}

async function registerSession(request: Request, env: Env): Promise<Response> {
  const context = await authenticate(request, env);
  ensureActiveAccount(context.profile);
  const existing = await getSession(env, context.sessionId);
  if (existing?.revoked_at) {
    throw new HttpError(401, "session_revoked", "Esta sesión fue revocada.");
  }

  const now = new Date().toISOString();
  const expiresAt = new Date((context.claims.exp ?? 0) * 1000).toISOString();
  const userAgent = request.headers.get("User-Agent")?.slice(0, 512) ?? null;
  if (existing) {
    if (existing.user_id !== context.user.id) {
      throw new HttpError(403, "session_owner_mismatch", "La sesión no pertenece a esta cuenta.");
    }
    await patchRows(
      env,
      "auth_sessions",
      `session_id=eq.${context.sessionId}&user_id=eq.${context.user.id}&revoked_at=is.null`,
      { last_seen_at: now, expires_at: expiresAt, user_agent: userAgent },
    );
  } else {
    const result = await serviceRequest(
      env,
      `/rest/v1/auth_sessions?on_conflict=session_id`,
      {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify({
          session_id: context.sessionId,
          user_id: context.user.id,
          created_at: now,
          last_seen_at: now,
          expires_at: expiresAt,
          user_agent: userAgent,
        }),
      },
    );
    if (!result.ok) throw databaseError("No se pudo registrar la sesión.");
  }

  return json({ ok: true });
}

async function revokeCurrentSession(
  request: Request,
  env: Env,
): Promise<Response> {
  const context = await authenticate(request, env);
  ensureActiveAccount(context.profile);
  await revokeOwnedSession(env, context.user.id, context.sessionId);
  return json({ ok: true });
}

async function listSessions(request: Request, env: Env): Promise<Response> {
  const context = await authorize(request, env, true);
  const now = new Date().toISOString();
  const query = new URLSearchParams({
    select: "session_id,created_at,last_seen_at,expires_at,user_agent",
    user_id: `eq.${context.user.id}`,
    revoked_at: "is.null",
    expires_at: `gt.${now}`,
    order: "last_seen_at.desc",
  });
  const result = await serviceRequest(env, `/rest/v1/auth_sessions?${query}`);
  if (!result.ok) throw databaseError("No se pudieron consultar las sesiones.");
  const rows = (await result.json()) as Omit<SessionRow, "user_id" | "revoked_at">[];
  return json({
    sessions: rows.map((row) => ({
      session_id: row.session_id,
      created_at: row.created_at,
      last_seen_at: row.last_seen_at,
      expires_at: row.expires_at,
      device_label: row.user_agent,
      is_current: row.session_id === context.sessionId,
    })),
  });
}

async function revokeSession(
  request: Request,
  env: Env,
  sessionId: string,
): Promise<Response> {
  const context = await authorize(request, env, true);
  await revokeOwnedSession(env, context.user.id, sessionId);
  return json({ ok: true });
}

async function revokeOwnedSession(
  env: Env,
  userId: string,
  sessionId: string,
): Promise<void> {
  const result = await patchRows(
    env,
    "auth_sessions",
    `session_id=eq.${sessionId}&user_id=eq.${userId}&revoked_at=is.null`,
    { revoked_at: new Date().toISOString() },
  );
  if (!result.length) {
    throw new HttpError(404, "session_not_found", "No se encontró una sesión activa.");
  }
}

async function authorize(
  request: Request,
  env: Env,
  requireMfa: boolean,
): Promise<AuthContext> {
  const context = await authenticate(request, env);
  ensureActiveAccount(context.profile);
  await ensureSessionActive(env, context);
  if (requireMfa && context.profile.mfa_required && context.claims.aal !== "aal2") {
    throw new HttpError(403, "mfa_required", "Se requiere una sesión verificada con MFA.");
  }
  return context;
}

async function authenticate(request: Request, env: Env): Promise<AuthContext> {
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token || token === request.headers.get("Authorization")) {
    throw new HttpError(401, "unauthorized", "Se requiere una sesión válida.");
  }

  const userResponse = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
    },
  });
  if (!userResponse.ok) {
    throw new HttpError(401, "unauthorized", "La sesión expiró o fue revocada.");
  }
  const user = (await userResponse.json()) as AuthUser;
  const claims = decodeClaims(token);
  if (!user.id || claims.sub !== user.id || !claims.session_id || !claims.exp) {
    throw new HttpError(401, "invalid_token", "El token de sesión no es válido.");
  }
  const profiles = await getRows<SecurityProfile>(
    env,
    "user_security_profiles",
    `select=account_status,mfa_required&id=eq.${user.id}&limit=1`,
  );
  if (!profiles[0]) {
    throw new HttpError(403, "account_unavailable", "La cuenta no está habilitada.");
  }
  return {
    user,
    claims,
    sessionId: claims.session_id,
    profile: profiles[0],
  };
}

async function ensureSessionActive(env: Env, context: AuthContext): Promise<void> {
  const now = new Date().toISOString();
  const sessions = await getRows<SessionRow>(
    env,
    "auth_sessions",
    `select=session_id,user_id,created_at,last_seen_at,expires_at,user_agent,revoked_at&session_id=eq.${context.sessionId}&user_id=eq.${context.user.id}&revoked_at=is.null&expires_at=gt.${now}&limit=1`,
  );
  if (!sessions[0]) {
    throw new HttpError(401, "session_revoked", "La sesión expiró o fue revocada.");
  }
  await patchRows(
    env,
    "auth_sessions",
    `session_id=eq.${context.sessionId}&user_id=eq.${context.user.id}&revoked_at=is.null`,
    { last_seen_at: now },
  );
}

function ensureActiveAccount(profile: SecurityProfile): void {
  if (profile.account_status !== "active") {
    throw new HttpError(403, "account_disabled", "La cuenta está desactivada.");
  }
}

async function getSession(env: Env, sessionId: string): Promise<SessionRow | null> {
  const rows = await getRows<SessionRow>(
    env,
    "auth_sessions",
    `select=session_id,user_id,created_at,last_seen_at,expires_at,user_agent,revoked_at&session_id=eq.${sessionId}&limit=1`,
  );
  return rows[0] ?? null;
}

async function getRows<T>(
  env: Env,
  table: string,
  query: string,
): Promise<T[]> {
  const result = await serviceRequest(env, `/rest/v1/${table}?${query}`);
  if (!result.ok) throw databaseError(`No se pudo consultar ${table}.`);
  return (await result.json()) as T[];
}

async function patchRows(
  env: Env,
  table: string,
  query: string,
  values: Record<string, unknown>,
): Promise<unknown[]> {
  const result = await serviceRequest(env, `/rest/v1/${table}?${query}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(values),
  });
  if (!result.ok) throw databaseError(`No se pudo actualizar ${table}.`);
  return (await result.json()) as unknown[];
}

function serviceRequest(
  env: Env,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  return fetch(`${env.SUPABASE_URL}${path}`, {
    ...init,
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
}

function decodeClaims(token: string): JwtClaims {
  try {
    const encoded = token.split(".")[1];
    if (!encoded) throw new Error("Missing token payload");
    const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(normalized)) as JwtClaims;
    return payload;
  } catch {
    throw new HttpError(401, "invalid_token", "El token de sesión no es válido.");
  }
}

function databaseError(message: string): HttpError {
  return new HttpError(503, "identity_store_unavailable", message);
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: jsonHeaders,
  });
}

function makeCorsHeaders(origin: string | null, configuredOrigins: string): Headers {
  const allowed = configuredOrigins
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const headers = new Headers({
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  });
  if (origin && allowed.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return headers;
}

function withCors(response: Response, headers: Headers): Response {
  const merged = new Headers(response.headers);
  headers.forEach((value, key) => merged.set(key, value));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: merged,
  });
}
