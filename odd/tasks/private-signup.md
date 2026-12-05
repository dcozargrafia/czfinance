# private-signup — registro por código de invitación

Cerrar el registro público del despliegue propio y permitir altas sólo a un grupo reducido
mediante un código de invitación compartido. La demo de invitados también se cierra.

## Specs

- **S1 — Registro cerrado al público.** Sin el código correcto no se crea ninguna cuenta: ni
  desde el formulario ni llamando `POST /api/auth/sign-up/email` directamente. El rechazo es del
  servidor, no de la interfaz.
- **S2 — Grupo reducido con código.** El código es un único valor compartido, configurado con el
  secret `SIGNUP_INVITE_CODE` (`wrangler secret put` en producción, `.dev.vars` en local). Quien lo
  tenga crea su cuenta; sin código configurado el registro queda cerrado (fail-closed).
- **S3 — Rotación inmediata.** Cambiar `SIGNUP_INVITE_CODE` revoca el acceso de inmediato, sin
  redeploy: el siguiente alta con el código viejo se rechaza.
- **S4 — Demo cerrada.** No existe el botón "Try the demo" y el servidor no emite invitados nuevos.
- **S5 — Mensajes traducidos.** El formulario pide el código sólo cuando el servidor lo exige, y el
  rechazo muestra un mensaje traducido en `es` y `en`, según el patrón existente de i18n.
- **S6 — No rompe lo existente.** Login, OAuth/MCP, reseteo de contraseña y onboarding siguen
  igual; las cuentas ya creadas no se ven afectadas.

## Tasks

- **T1** — Gate del código en el servidor y en el formulario. `S1, S2, S3, S5, S6`. Route: writer.
  Commit: `51e7ca3`.
- **T2** — Cerrar la demo de invitados. `S4`. Route: writer. Commit: `51e7ca3`.

Un solo commit para ambas tareas (1413 líneas, casi todas borrados de la demo): el gate y el cierre
comparten `auth.ts`, los tests de auth y los catálogos de i18n, así que separarlos habría producido un
commit intermedio que no compila. La revisión los toma juntos.

## Log

- **L1** — «quiero que veas este repo y me ayudes a hacerlo nuestro, es decir a desplegar, a
  configurar lo que ncesitemos, a entenderlo, ...) no hagas nada sin mi consentimiento pero vamos
  apor ello»
- **L2** — «cómo podríamos cerrarlo al público pero aún así permitir que un reducido grupo se pueda
  abrir cuenta?»
- **L3** — «codigo de invitación»
- **L4** — Demo: «Cerrarlo también (Recomendado)»
- **L5** — Verificación: `check-types` exit 0; tests 407 (api) + 58 (web) + 5 (scripts), 0 fallos. El
  verificador independiente (`gentle-ai-verify`) falló por cuota del proveedor y quedó como hueco;
  `assess` resolvió que la revisión nativa es la vista externa y que no corre un verificador aparte.
- **L6** — `assess` sobre `b969b0e..51e7ca3`: riesgo medio, nativo alto, `reviewDue: true`.
- **L7** — Revisión nativa iniciada con consentimiento (linaje `review-d210c646ea62dc88`), pero el modelo
  revisor agotó su cuota de 5 horas. Decisión del usuario: mergear sin revisión. El linaje queda congelado
  en `reviewing`; retomarlo no pierde trabajo si se quiere más adelante.
- **L8** — Merge por fast-forward a `main` (`b969b0e..51e7ca3`) y deploy por CI en verde
  (run 47574249394). Verificado contra producción: `/api/auth-config` informa
  `signUpRequiresInviteCode: true`; el alta sin código y con código equivocado devuelve `403
  SIGNUP_INVITE_CODE_INVALID`, con mensaje en `es` y `en`; `/api/auth/sign-in/anonymous` devuelve `404`;
  la base sigue con un solo usuario, el dueño.
