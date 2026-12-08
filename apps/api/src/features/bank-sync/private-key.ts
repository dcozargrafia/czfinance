/**
 * The Enable Banking application key the user uploads. It has to be a PKCS#8 RSA private key that
 * can sign an RS256 JWT: WebCrypto's own import is the check, so nothing here parses ASN.1.
 */

/** The largest `.pem` this app reads: an RSA 4096 key is about 3.3 KB, and nothing valid is near 8. */
export const MAX_PRIVATE_KEY_CHARS = 8 * 1024

const PKCS8_PEM = /^-----BEGIN PRIVATE KEY-----([\s\S]*)-----END PRIVATE KEY-----$/

/**
 * True when the text is a PKCS#8 RSA private key usable for RS256. A PKCS#1 file
 * (`BEGIN RSA PRIVATE KEY`), another algorithm, or a truncated body is not.
 */
export async function isRs256PrivateKey(pem: string): Promise<boolean> {
  const text = pem.trim()
  if (text.length > MAX_PRIVATE_KEY_CHARS) return false
  const body = PKCS8_PEM.exec(text)?.[1]
  if (body === undefined) return false
  try {
    await crypto.subtle.importKey(
      'pkcs8',
      Uint8Array.from(atob(body.replace(/\s/g, '')), (char) => char.charCodeAt(0)),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    return true
  } catch {
    return false
  }
}
