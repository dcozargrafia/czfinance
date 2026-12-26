import { describe, expect, it, vi } from 'vitest';

const captured = vi.hoisted(() => ({
  options: undefined as { validateSearch?: (search: Record<string, unknown>) => unknown } | undefined,
}));

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: { validateSearch?: (search: Record<string, unknown>) => unknown }) => {
    captured.options = options;
    return {};
  },
  useSearch: () => ({}),
}));
vi.mock('#/shared/ui/focus-layout', () => ({ FocusLayout: () => null }));
vi.mock('#/features/auth/sign-in-form', () => ({ SignInForm: () => null }));

describe('sign-in search', () => {
  it('keeps the deleted notice only for ?deleted=1', async () => {
    await import('#/routes/sign-in');
    const validate = captured.options?.validateSearch;
    expect(validate?.({ deleted: 1 })).toEqual({ deleted: '1' });
    expect(validate?.({ deleted: '1' })).toEqual({ deleted: '1' });
    expect(validate?.({ deleted: '0' })).toEqual({ deleted: undefined });
    expect(validate?.({})).toEqual({ deleted: undefined });
  });
});
