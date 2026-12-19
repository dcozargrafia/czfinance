import { Hono } from 'hono';
import type { AppEnv } from '../../app-env.ts';
import { getInstanceSettings } from '../admin/admin-settings.ts';
import { checkNeedsSetup } from '../admin/auth-access.ts';
import { defaultRegistrationMode } from '../admin/invite-rules.ts';
import { emailSenderFrom } from '../email/email-sender.ts';
import { inviteCodeFrom } from './invite-code.ts';

/** What the web needs to know before anyone signs in. No secrets. */
export const authConfigRoutes = new Hono<AppEnv>().get('/', async (c) => {
  const passwordReset = emailSenderFrom(c.env) !== null;
  const db = c.get('db');
  if (!db) {
    return c.json({
      passwordReset,
      registrationMode: defaultRegistrationMode(inviteCodeFrom(c.env) !== null),
      demoEnabled: true,
      needsSetup: false,
    });
  }
  const [settings, needsSetup] = await Promise.all([getInstanceSettings(db, c.env), checkNeedsSetup(db)]);
  return c.json({
    passwordReset,
    registrationMode: settings.registrationMode,
    demoEnabled: settings.demoEnabled,
    needsSetup,
  });
});
