/**
 * The headers that tell a bank a person is behind a call (PSD2's PSU headers). They are the only way
 * a user-initiated fetch spends the attended quota instead of the small unattended one, and a bank
 * that declares them in `GET /aspsps` refuses a call that carries none.
 */

/**
 * Request header to the name the bank expects. The spellings are Enable Banking's, including the
 * lowercase `l` of `Psu-Accept-language`.
 */
const FROM_REQUEST: [header: string, name: string][] = [
  ['cf-connecting-ip', 'Psu-Ip-Address'],
  ['user-agent', 'Psu-User-Agent'],
  ['referer', 'Psu-Referer'],
  ['accept', 'Psu-Accept'],
  ['accept-charset', 'Psu-Accept-Charset'],
  ['accept-encoding', 'Psu-Accept-Encoding'],
  ['accept-language', 'Psu-Accept-language'],
];

/**
 * The PSU headers one request can carry, skipping the ones it does not have. `Psu-Geo-Location` is
 * never among them: the app has no reliable position, and a guessed one would be a lie the bank
 * believes.
 */
export function psuHeadersFromRequest(headers: Headers): Record<string, string> {
  const built: Record<string, string> = {};
  for (const [header, name] of FROM_REQUEST) {
    const value = headers.get(header)?.trim();
    if (value) built[name] = value;
  }
  return built;
}

/** Whether `built` carries every header the bank declared in `required_psu_headers`. */
export function coversPsuHeaders(required: string[], built: Record<string, string>): boolean {
  // HTTP names are case-insensitive, and a bank may spell them differently than the request does.
  const present = new Set(Object.keys(built).map((name) => name.toLowerCase()));
  return required.every((name) => present.has(name.toLowerCase()));
}
