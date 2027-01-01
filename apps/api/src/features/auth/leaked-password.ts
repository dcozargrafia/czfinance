import { log } from '../../shared/log.ts';

const RANGE_URL = 'https://api.pwnedpasswords.com/range/';
const LEAK_CHECK_TIMEOUT_MS = 2_000;
/** The service finds a password by these first characters of its hash, and learns nothing else. */
const PREFIX_LENGTH = 5;

async function sha1Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return Buffer.from(digest).toString('hex').toUpperCase();
}

/** Each line is `<rest of the hash>:<times seen>`. The padding lines are seen 0 times. */
const isListed = (lines: string, rest: string) =>
  lines.split('\n').some((line) => {
    const [suffix, seen] = line.trim().split(':');
    return suffix?.toUpperCase() === rest && Number(seen) > 0;
  });

/**
 * Whether a password is in Have I Been Pwned's list of leaked ones. With no answer in time it is
 * accepted: that service being down must not stop anyone from signing up or changing a password.
 *
 * Not Better Auth's `isPasswordCompromised`: it takes no signal to stop a slow request, and it turns
 * every failure into the same error.
 */
export async function isLeakedPassword(password: string, requestId?: string): Promise<boolean> {
  const hash = await sha1Hex(password);
  let leaked = false;
  try {
    const response = await fetch(`${RANGE_URL}${hash.slice(0, PREFIX_LENGTH)}`, {
      // Padded, so the size of the answer does not tell which prefix was asked for.
      headers: { 'Add-Padding': 'true', 'User-Agent': 'CZFinance' },
      signal: AbortSignal.timeout(LEAK_CHECK_TIMEOUT_MS),
    });
    if (response.ok) {
      leaked = isListed(await response.text(), hash.slice(PREFIX_LENGTH));
    } else {
      log.error('auth.leak_check_failed', { requestId, reason: `http_${response.status}` });
    }
  } catch (error) {
    // Its name alone: the message of a failed request can carry the address, and with it the prefix.
    log.error('auth.leak_check_failed', { requestId, reason: error instanceof Error ? error.name : 'unknown' });
  }
  return leaked;
}
