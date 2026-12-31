import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createTestApp } from './app.ts';

const ORIGIN = 'https://app.test';
const REDIRECT_URI = 'https://agent.test/callback';
const VERIFIER = 'v'.repeat(50);

export type Tokens = { access_token: string; refresh_token?: string };

/** A signed-in user and an agent it authorized, through the real OAuth endpoints. */
export async function setupAgent(app = createTestApp(), email = 'ana@example.com') {
  const { userId, cookie } = await app.signUp(email);

  const postJson = (path: string, body: object, as = cookie) =>
    app.request(path, {
      method: 'POST',
      headers: { cookie: as, origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const registered = await postJson('/api/auth/oauth2/register', {
    client_name: 'Agent',
    redirect_uris: [REDIRECT_URI],
    token_endpoint_auth_method: 'client_secret_post',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  });
  const { client_id, client_secret } = (await registered.json()) as { client_id: string; client_secret: string };

  /** What the agent itself sends: a form with its credentials and no cookie. */
  const agentPost = (path: string, fields: Record<string, string>) =>
    app.request(`/api/auth/oauth2/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id, client_secret, ...fields }).toString(),
    });

  /** Where the authorization endpoint sends the user: the consent page, or back to the agent with a code. */
  async function requestAuthorization(scope: string, resource?: string, as = cookie) {
    const query = new URLSearchParams({
      client_id,
      scope,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      state: 'state',
      code_challenge: createHash('sha256').update(VERIFIER).digest('base64url'),
      code_challenge_method: 'S256',
      ...(resource && { resource }),
    });
    const authorized = await app.request(`/api/auth/oauth2/authorize?${query}`, { headers: { cookie: as } });
    return new URL(authorized.headers.get('location')!, ORIGIN);
  }

  /** Authorize, consent and exchange the code. With no `resource` the access token is opaque. */
  async function authorize(scope: string, resource?: string, as = cookie): Promise<Tokens> {
    let next = await requestAuthorization(scope, resource, as);
    // The user is asked once per agent and scope; after that the code comes back at once.
    if (next.pathname === '/consent') {
      const oauth_query = next.search.slice(1);
      const consent = await postJson('/api/auth/oauth2/consent', { accept: true, oauth_query }, as);
      next = new URL(((await consent.json()) as { url: string }).url);
    }
    const token = await agentPost('token', {
      grant_type: 'authorization_code',
      code: next.searchParams.get('code')!,
      redirect_uri: REDIRECT_URI,
      code_verifier: VERIFIER,
      ...(resource && { resource }),
    });
    assert.equal(token.status, 200);
    return (await token.json()) as Tokens;
  }

  const refresh = (tokens: Tokens, resource?: string) =>
    agentPost('token', {
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token!,
      ...(resource && { resource }),
    });
  const isActive = async (token: string) => {
    const response = await agentPost('introspect', { token });
    assert.equal(response.status, 200);
    return ((await response.json()) as { active: boolean }).active;
  };
  return { app, userId, cookie, postJson, requestAuthorization, authorize, refresh, isActive };
}

export type AgentSetup = Awaited<ReturnType<typeof setupAgent>>;

export const MCP_RESOURCE = `${ORIGIN}/mcp`;

export const listTools = (app: AgentSetup['app'], accessToken?: string) =>
  app.request('/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(accessToken && { authorization: `Bearer ${accessToken}` }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
