import { Hono } from 'hono'
import type { AppEnv } from '../../app-env'
import { emailSenderFrom } from '../email/email-sender.ts'
import { inviteCodeFrom } from './invite-code.ts'

/** What the web needs to know before anyone signs in. No secrets. */
export const authConfigRoutes = new Hono<AppEnv>().get('/', (c) =>
  c.json({
    passwordReset: emailSenderFrom(c.env) !== null,
    // The form asks for the code only when the server holds one; the code itself never leaves here.
    signUpRequiresInviteCode: inviteCodeFrom(c.env) !== null,
  }),
)
