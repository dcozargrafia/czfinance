import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from './app.ts';

const { mcpTools } = await import('../features/mcp/mcp.routes.ts');

// Savings goals are gone (#186). The savings products and the pockets (D14) stay.

test('no MCP tool manages or mentions a savings goal', () => {
  assert.ok(mcpTools.length > 50);
  for (const tool of mcpTools) {
    assert.doesNotMatch(tool.name, /goal|savings/, tool.name);
    assert.doesNotMatch(tool.description, /\bgoals?\b/i, tool.name);
  }
});

test('the savings goals API is gone', async () => {
  const { request, signUp } = createTestApp();
  const { cookie } = await signUp();
  assert.equal((await request('/api/savings', { headers: { cookie } })).status, 404);
});

test('the full export has no savings goals', async () => {
  const { request, signUp } = createTestApp();
  const { cookie } = await signUp();
  const res = await request('/api/user-data/export', { headers: { cookie } });
  assert.equal(res.status, 200);
  assert.doesNotMatch(await res.text(), /savings_?(goal|contribution)/i);
});
