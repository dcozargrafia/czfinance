import assert from 'node:assert/strict';
import { createECDH, generateKeyPairSync } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

/**
 * The push pieces a test needs to deliver a real notification: the instance's VAPID pair, and a
 * browser subscription stored for a user. The payload is signed, so a stand-in key would not do.
 */

/** The VAPID pair a real instance holds, in the base64url of the Worker secrets. */
export function vapidConfig() {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const { x, y, d } = privateKey.export({ format: 'jwk' });
  assert.ok(x && y && d);
  const publicKey = Buffer.concat([Buffer.of(4), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]);
  return { subject: 'mailto:push@example.com', publicKey: publicKey.toString('base64url'), privateKey: d };
}

/** One browser subscribed to push for a user: the endpoint a delivery is sent to. */
export function seedPushSubscription(sqlite: DatabaseSync, userId: string, endpoint = 'https://push.example.com/ana') {
  const key = createECDH('prime256v1').generateKeys().toString('base64url');
  sqlite
    .prepare(
      'INSERT INTO push_subscription (id, user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, 1)',
    )
    .run(`sub-${endpoint}`, userId, endpoint, key, Buffer.alloc(16).toString('base64url'));
  return endpoint;
}
