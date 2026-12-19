import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { inviteCodeFrom, type AccessEnv } from '../auth/invite-code.ts';
import { emailSenderFrom, type EmailEnv } from '../email/email-sender.ts';
import { INSTANCE_SETTINGS_ID, instanceSettings } from './admin.schema.ts';
import {
  defaultRegistrationMode,
  isRegistrationMode,
  REGISTRATION_MODES,
  type RegistrationMode,
} from './invite-rules.ts';

export type InstanceSettingsView = {
  registrationMode: RegistrationMode;
  demoEnabled: boolean;
  envInviteCodeConfigured: boolean;
  emailConfigured: boolean;
};

export const updateInstanceSettingsInput = z.object({
  registrationMode: z.enum(REGISTRATION_MODES).optional(),
  demoEnabled: z.boolean().optional(),
});

export type UpdateInstanceSettingsInput = z.infer<typeof updateInstanceSettingsInput>;

/** Reads the effective instance settings, falling back to safe defaults when no row exists yet. */
export async function getInstanceSettings(db: Db, env: AccessEnv & EmailEnv): Promise<InstanceSettingsView> {
  const envInviteCodeConfigured = inviteCodeFrom(env) !== null;
  const emailConfigured = emailSenderFrom(env) !== null;
  const row = await db.select().from(instanceSettings).where(eq(instanceSettings.id, INSTANCE_SETTINGS_ID)).get();

  if (!row) {
    return {
      registrationMode: defaultRegistrationMode(envInviteCodeConfigured),
      demoEnabled: true,
      envInviteCodeConfigured,
      emailConfigured,
    };
  }

  return {
    registrationMode: isRegistrationMode(row.registrationMode)
      ? row.registrationMode
      : defaultRegistrationMode(envInviteCodeConfigured),
    demoEnabled: row.demoEnabled,
    envInviteCodeConfigured,
    emailConfigured,
  };
}

/** Upserts the singleton instance_settings row and returns the updated effective view. */
export async function updateInstanceSettings(
  db: Db,
  env: AccessEnv & EmailEnv,
  input: UpdateInstanceSettingsInput,
): Promise<InstanceSettingsView> {
  const current = await getInstanceSettings(db, env);
  const registrationMode = input.registrationMode ?? current.registrationMode;
  const demoEnabled = input.demoEnabled ?? current.demoEnabled;
  const now = new Date();

  await db
    .insert(instanceSettings)
    .values({
      id: INSTANCE_SETTINGS_ID,
      registrationMode,
      demoEnabled,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: instanceSettings.id,
      set: {
        registrationMode,
        demoEnabled,
        updatedAt: now,
      },
    });

  return {
    registrationMode,
    demoEnabled,
    envInviteCodeConfigured: current.envInviteCodeConfigured,
    emailConfigured: current.emailConfigured,
  };
}
