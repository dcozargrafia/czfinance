/**
 * AES-GCM-256 over WebCrypto: the one way this app seals a secret it has to store and later read
 * back. The additional authenticated data is never stored with the ciphertext, so a sealed value
 * only opens when the caller passes the same AAD again.
 */

/** A sealed value as it goes into the database: base64 ciphertext and the IV it was sealed with. */
export type Sealed = { ciphertext: string; iv: string };

const KEY_BYTES = 32;
/** 96 bits is what AES-GCM takes as its IV, and what WebCrypto generates in one call. */
const IV_BYTES = 12;

const bytesOf = (base64: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(base64);
  // An explicit buffer, not `Uint8Array.from`: WebCrypto's BufferSource is typed against
  // `ArrayBuffer` in one workspace and against `ArrayBufferLike` in the other.
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
};

const base64Of = (bytes: Uint8Array | ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(bytes)));

/** The AES-GCM key from a base64 secret. Throws when it does not decode to exactly 32 bytes. */
export async function aesKeyFrom(secret: string): Promise<CryptoKey> {
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = bytesOf(secret);
  } catch {
    throw new Error(`the encryption key must be ${KEY_BYTES} bytes of base64`);
  }
  // A short key would still import: GCM accepts 128 and 192 bits, and the extra length must be
  // refused here rather than quietly downgrading what the design promises.
  if (bytes.length !== KEY_BYTES) throw new Error(`the encryption key must be ${KEY_BYTES} bytes of base64`);
  return crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/** Seals `plaintext` with a fresh random IV. `aad` is authenticated but never stored. */
export async function encrypt(plaintext: string, aad: string, key: CryptoKey): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(aad) },
    key,
    new TextEncoder().encode(plaintext),
  );
  return { ciphertext: base64Of(ciphertext), iv: base64Of(iv) };
}

/** Opens a sealed value. It rejects when the ciphertext, the IV or the AAD is not the one sealed. */
export async function decrypt(sealed: Sealed, aad: string, key: CryptoKey): Promise<string> {
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytesOf(sealed.iv), additionalData: new TextEncoder().encode(aad) },
    key,
    bytesOf(sealed.ciphertext),
  );
  return new TextDecoder().decode(plaintext);
}
