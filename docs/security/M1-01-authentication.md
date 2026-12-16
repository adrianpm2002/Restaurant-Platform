# M1-01 — Autenticación y sesiones

## Alcance implementado

- Inicio/cierre de sesión con Supabase Auth; no hay registro público.
- Recuperación y actualización de contraseña, confirmación de correo y reenvío de verificación.
- MFA TOTP obligatorio por defecto para cuentas aprovisionadas, incluido enrolamiento inicial.
- Validación de sesión, estado de cuenta y nivel MFA en Cloudflare Workers.
- Registro, consulta y revocación de sesiones desde la propia cuenta.
- Las sesiones revocadas o expiradas quedan bloqueadas en la API aunque el token aún no haya expirado.

La API verifica el token consultando Supabase Auth, obtiene el perfil de seguridad desde PostgreSQL y exige `aal2` para rutas protegidas. El cliente no puede escribir el perfil ni las sesiones: la API usa la clave de servicio únicamente en el Worker. Las operaciones de negocio deberán pasar por esta validación y las tablas futuras tendrán políticas RLS propias.

## Política de protección

- El control temporal de intentos fallidos usa los límites y respuestas `429` de Supabase Auth. No hay un contador alternativo en el navegador.
- “Confiar en este dispositivo” conserva localmente una sesión que ya completó MFA durante un máximo de 30 días. No omite la validación `aal2` ni convierte un token sin MFA en uno verificado.
- Se aplica `mfa_required = true` al crear perfiles; ajustar excepciones de usuarios limitados requiere la asignación RBAC del siguiente subsistema, no datos enviados por el cliente.

## Puesta en marcha local

1. Instala dependencias desde la raíz: `npm install`.
2. Copia `apps/web/.env.example` a `apps/web/.env.local` y configura la URL y la clave pública/anon de Supabase.
3. Copia `apps/api/.dev.vars.example` a `apps/api/.dev.vars`; configura URL, clave anon y `SUPABASE_SERVICE_ROLE_KEY`. La clave de servicio nunca va en variables `VITE_*`.
4. Aplica `database/migrations/0001_authentication.sql` en el SQL Editor de Supabase.
5. En Supabase Auth, deshabilita los registros públicos, configura el correo de confirmación, habilita MFA TOTP, y agrega `http://localhost:5173/auth/callback` como URL de redirección permitida. Configura límites de Auth en el panel de Supabase.
6. Invita la primera cuenta administrativa desde un canal controlado de Supabase Auth. El trigger crea el perfil con cuenta activa y MFA obligatorio.
7. Ejecuta `npm run dev:api` y, en otra terminal, `npm run dev`.

El panel privado actual sirve para validar identidad y gestionar sesiones; todavía no contiene permisos RBAC ni operaciones de compañías. El acceso a esas operaciones debe añadirse junto al M1-02 y comprobarse en el backend.
