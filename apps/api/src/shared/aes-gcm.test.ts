import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aesKeyFrom, decrypt, encrypt } from './aes-gcm.ts';

/** A random 32-byte secret in the base64 the Worker secret holds. */
const secret = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));

test('a sealed secret comes back exactly with the same key and the same AAD', async () => {
  const key = await aesKeyFrom(secret());
  const sealed = await encrypt('-----BEGIN PRIVATE KEY-----\nsecret\n-----END PRIVATE KEY-----', 'user-1', key);
  assert.equal(await decrypt(sealed, 'user-1', key), '-----BEGIN PRIVATE KEY-----\nsecret\n-----END PRIVATE KEY-----');
});

test('each write uses a fresh IV, so the same secret never seals the same way twice', async () => {
  const key = await aesKeyFrom(secret());
  const first = await encrypt('same', 'user-1', key);
  const second = await encrypt('same', 'user-1', key);
  assert.notEqual(first.iv, second.iv);
  assert.notEqual(first.ciphertext, second.ciphertext);
  assert.equal(Uint8Array.from(atob(first.iv), (char) => char.charCodeAt(0)).length, 12);
});

test('a ciphertext moved to another AAD does not open', async () => {
  const key = await aesKeyFrom(secret());
  const sealed = await encrypt('user one key', 'user-1', key);
  await assert.rejects(decrypt(sealed, 'user-2', key));
});

test('a tampered ciphertext does not open', async () => {
  const key = await aesKeyFrom(secret());
  const sealed = await encrypt('user one key', 'user-1', key);
  const bytes = Uint8Array.from(atob(sealed.ciphertext), (char) => char.charCodeAt(0));
  bytes[0] = bytes[0]! ^ 0xff;
  const tampered = { ...sealed, ciphertext: btoa(String.fromCharCode(...bytes)) };
  await assert.rejects(decrypt(tampered, 'user-1', key));
});

test('a secret that is not 32 bytes is refused instead of being stretched', async () => {
  await assert.rejects(aesKeyFrom(btoa('short')));
  await assert.rejects(aesKeyFrom(btoa(String.fromCharCode(...new Uint8Array(16)))));
  await assert.rejects(aesKeyFrom('not base64 at all!'));
});
