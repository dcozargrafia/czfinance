import type { createTestApp } from './app.ts';

/** A visitor who tried the demo: signed in as a guest, with its sample ledger. */
export async function signInGuest(app: ReturnType<typeof createTestApp>) {
  const headers = { origin: 'https://app.test', 'content-type': 'application/json' };
  const response = await app.request('/api/auth/sign-in/anonymous', { method: 'POST', headers, body: '{}' });
  if (!response.ok) throw new Error(`guest sign-in failed: ${response.status} ${await response.text()}`);
  const cookie = response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ');
  const { user } = (await response.json()) as { user: { id: string } };
  await app.request('/api/demo', { method: 'POST', headers: { ...headers, cookie } });
  return { userId: user.id, cookie };
}

/** An R2 bucket in memory. `refuse` makes its next deletes fail. */
export function memoryBucket() {
  const files = new Set<string>();
  let refusals = 0;
  const bucket = {
    put: async (key: string) => void files.add(key),
    get: async () => null,
    delete: async (keys: string | string[]) => {
      if (refusals > 0) {
        refusals -= 1;
        throw new Error('R2 is down');
      }
      for (const key of [keys].flat()) files.delete(key);
    },
  };
  return { files, bucket: bucket as unknown as R2Bucket, refuse: (times: number) => void (refusals = times) };
}

/** Attaches a PDF of `bytes` to one of the user's products. */
export function uploadFile(
  app: ReturnType<typeof createTestApp>,
  { userId, cookie }: { userId: string; cookie: string },
  bytes = 10,
) {
  const product = app.sqlite.prepare('SELECT id FROM product WHERE user_id = ? LIMIT 1').get(userId)!;
  const form = new FormData();
  form.set('sourceType', 'product');
  form.set('sourceId', String(product.id));
  form.set('file', new File([new Uint8Array(bytes)], 'terms.pdf', { type: 'application/pdf' }));
  return app.request('/api/documents', { method: 'POST', headers: { cookie, origin: 'https://app.test' }, body: form });
}
