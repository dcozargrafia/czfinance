/**
 * Keeps every test off the network; the `test` script loads it before any of them. A test that needs an
 * answer mocks `fetch` itself. The check of leaked passwords runs on every sign-up, so it finds none here.
 */
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const { origin } = new URL(input instanceof Request ? input.url : input);
  if (origin === 'https://api.pwnedpasswords.com') return new Response('');
  throw new Error(`a test reached the network: ${origin}`);
}) as typeof fetch;
