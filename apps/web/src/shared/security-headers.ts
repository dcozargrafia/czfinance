/** The headers of every answer. `public/_headers` repeats them for the static files, which skip the Worker. */
export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  // The origin and never the path, because a link to the app can carry a token in its query.
  'Referrer-Policy': 'strict-origin',
  // No `includeSubDomains`: the domain's other hosts are not this app's to decide.
  'Strict-Transport-Security': 'max-age=31536000',
} as const;

const NONCE_BYTES = 16;

/** One random value per page: the scripts that carry it are the ones this server wrote. */
export const createNonce = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(NONCE_BYTES))));

export const contentSecurityPolicy = (nonce: string) =>
  [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    // Inline styles: the components position with `style`, and the toasts and dialogs add a <style>.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

/** A copy of the answer with the headers above; with a nonce, a page also gets the policy, which only reports. */
export function withSecurityHeaders(response: Response, nonce?: string): Response {
  const secured = new Response(response.body, response);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) secured.headers.set(name, value);
  if (nonce && response.headers.get('content-type')?.startsWith('text/html')) {
    secured.headers.set('Content-Security-Policy-Report-Only', contentSecurityPolicy(nonce));
  }
  return secured;
}
