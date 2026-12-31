/** The router for a page rendered on its own: `vi.mock` gives it as `useRouter`, and it never navigates. */
export const idleRouter = {
  latestLocation: { href: '/', state: {} },
  state: { resolvedLocation: undefined },
  subscribe: () => () => {},
};
