import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from './app.ts';

const { default: app } = await import('../index.ts');

// Paths that answer without a session by design: Better Auth's own endpoints and the public config.
const PUBLIC_PREFIXES = ['/api/auth/', '/api/auth-config', '/.well-known/', '/mcp'];

// GHSA-h7mg-cq63-vhpq: before hono 4.13.16, RegExpRouter's compiled wildcard did not match an
// encoded line terminator, so a path holding one skipped wildcard middleware such as the
// `.use(requireSession)` every feature sub-app registers.
const LINE_TERMINATORS = ['%0A', '%0D', '%E2%80%A8', '%E2%80%A9'];

function guardedRoutes() {
  const seen = new Set<string>();
  const routes: Array<{ method: string; path: string }> = [];
  for (const { method, path } of app.routes) {
    if (method === 'ALL' || path.endsWith('*')) continue;
    if (PUBLIC_PREFIXES.some((prefix) => path.startsWith(prefix))) continue;
    const key = `${method} ${path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    routes.push({ method, path });
  }
  return routes;
}

// Every way to put a line terminator into one segment of the route, with params filled in.
function variants(path: string) {
  const segments = path.split('/').map((segment) => (segment.startsWith(':') ? 'x' : segment));
  const paths = new Set<string>();
  for (const terminator of LINE_TERMINATORS) {
    for (let i = 1; i < segments.length; i++) {
      for (const replacement of [`${segments[i]}${terminator}`, `${terminator}${segments[i]}`, terminator]) {
        paths.add(segments.with(i, replacement).join('/'));
      }
    }
    paths.add(`${segments.join('/')}/${terminator}`);
  }
  return [...paths];
}

test('no guarded route answers without a session when its path holds an encoded line terminator', async () => {
  const { request } = createTestApp();
  const routes = guardedRoutes();
  assert.ok(routes.length > 50, `expected the app's routes, found ${routes.length}`);

  const reached: string[] = [];
  for (const { method, path } of routes) {
    for (const variant of variants(path)) {
      const res = await request(variant, {
        method,
        headers: { 'content-type': 'application/json' },
        body: method === 'GET' ? undefined : '{}',
      });
      // 401/403 come from the guard; a plain-text 404 is Hono's not-found handler. Anything else ran a handler.
      const body = await res.text();
      const guarded = res.status === 401 || res.status === 403 || (res.status === 404 && !body.startsWith('{'));
      if (!guarded) reached.push(`${method} ${variant} -> ${res.status} ${body.slice(0, 80)}`);
    }
  }
  assert.deepEqual(reached, []);
});
