import type { Db } from '../../db';
import { confirmIdentity, type ConfirmIdentityInput, type PasswordVerifier } from './confirm-identity';
import { deleteStartOverRows } from './delete-owned-rows';
import { eraseUserData, type EraseDeps } from './erase-user-data';

/**
 * Empties an account without deleting it: the user confirms as for a delete, and keeps the login,
 * the role and what `keptOnStartOver` lists. With no settings left, the app opens on onboarding.
 * The last super_admin may do it, because the user row stays.
 */
export async function startOver(
  db: Db,
  userId: string,
  input: ConfirmIdentityInput,
  deps: EraseDeps & { verifyPassword: PasswordVerifier },
) {
  await confirmIdentity(db, userId, input, deps.verifyPassword);
  await eraseUserData(db, userId, deleteStartOverRows(db, userId), deps);
}
