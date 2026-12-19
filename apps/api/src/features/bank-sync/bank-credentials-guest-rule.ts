/**
 * The rule that keeps a guest from storing bank credentials.
 *
 * A guest explores the app but has no account of its own to attach a bank to, and a private key
 * left behind would outlive the demo. The rule is on its own, so it can be checked without a
 * database.
 */
export function blocksBankCredentials(row: { isAnonymous?: boolean | null } | undefined): boolean {
  return row?.isAnonymous === true;
}
