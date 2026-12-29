import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@dqfinance/i18n/runtime';
import { conversionPreview } from '#/features/recurring-transfers/recurring-transfers-api';
import { downloadDocument } from '#/features/documents/documents-api';
import { exportMovementsCsv, exportUserData } from '#/features/settings/account-data-api';
import { ApiError, READ_TIMEOUT_MS, api, unwrap } from '#/shared/api';
import { m } from '#/shared/i18n';
import { loadFailureText } from '#/shared/load-failure';
import { readDefaults } from '#/shared/read-defaults';

const fetchMock = vi.fn<typeof fetch>();
const outcome = (call: Promise<unknown>) =>
  call.then(
    () => null,
    (error: unknown) => error as ApiError,
  );
const timeoutError = () => new DOMException('signal timed out', 'TimeoutError');
const refusal = (status: number) => new Response(JSON.stringify({ code: 'nope', message: 'No' }), { status });

/** A server that never answers: the call ends only when its signal says so. */
const neverAnswers: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
  });

describe('the time limit of a call', () => {
  // The test's own clock: `AbortSignal.timeout` does not follow fake timers.
  let limits: { ms: number; expire: () => void }[];
  beforeEach(() => {
    setLocale('es', { reload: false });
    limits = [];
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController();
      limits.push({ ms, expire: () => controller.abort(timeoutError()) });
      return controller.signal;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('ends a read with no answer at 15 s, in the words of the app', async () => {
    fetchMock.mockImplementation(neverAnswers);
    const read = outcome(unwrap(api.api.accounts.$get()));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(limits.map(({ ms }) => ms)).toEqual([15_000]);
    expect(READ_TIMEOUT_MS).toBe(15_000);

    limits[0]!.expire();
    const error = await read;
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'timeout', message: m.error_network() });
  });

  it('covers an answer that stops halfway', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: () => Promise.reject(timeoutError()) } as Response);
    expect(await outcome(unwrap(api.api.accounts.$get()))).toMatchObject({ code: 'timeout' });
  });

  it('tells a failure with no message of its own from one the API explains', async () => {
    fetchMock.mockImplementation(async () => new Response('<h1>Bad gateway</h1>', { status: 502 }));
    const unexplained = await outcome(unwrap(api.api.accounts.$get()));
    expect(unexplained).toMatchObject({ message: m.error_generic(), status: 502 });
    expect(loadFailureText(unexplained)).toBe(m.error_load());
    expect(loadFailureText(new TypeError('x is undefined'))).toBe(m.error_load());

    fetchMock.mockImplementation(async () => refusal(500));
    expect(loadFailureText(await outcome(unwrap(api.api.accounts.$get())))).toBe('No');
  });

  it('puts none on a write, which may have been saved', async () => {
    fetchMock.mockImplementation(async () => new Response('{}'));
    await unwrap(api.api.budgets.$post({ json: { categoryId: 'c', amount: 1 } as never }));
    await unwrap(api.api.budgets[':id'].$delete({ param: { id: 'b' } }));
    expect(fetchMock.mock.calls.map(([, init]) => [init?.method, init?.signal])).toEqual([
      ['POST', undefined],
      ['DELETE', undefined],
    ]);
    expect(limits).toEqual([]);
  });

  it('puts none on a download, and one on a preview that only reads', async () => {
    fetchMock.mockImplementation(async () => new Response('{}'));
    await downloadDocument('d');
    await exportUserData();
    await exportMovementsCsv();
    expect(limits).toEqual([]);
    await conversionPreview('r', { type: 'product', id: 'p' } as never);
    expect(limits).toHaveLength(1);
    // The session cookie still travels with a call that brings its own options.
    expect(fetchMock.mock.calls.every(([, init]) => init?.credentials === 'include')).toBe(true);
  });

  describe('how often a failed read is sent', () => {
    const sends = async () => {
      const client = new QueryClient({ defaultOptions: { queries: { ...readDefaults, retryDelay: 0 } } });
      await outcome(client.fetchQuery({ queryKey: ['x'], queryFn: () => unwrap(api.api.accounts.$get()) }));
      return fetchMock.mock.calls.length;
    };

    it.each([
      [400, 1],
      [401, 1],
      [403, 1],
      [404, 1],
      [409, 1],
      [429, 2],
      [500, 2],
      [503, 2],
    ])('a %i goes out %i time(s)', async (status, times) => {
      fetchMock.mockImplementation(async () => refusal(status));
      expect(await sends()).toBe(times);
    });

    it('a broken connection goes out twice', async () => {
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
      expect(await sends()).toBe(2);
    });

    it('one that waited 15 s goes out once, so the error does not take 30', async () => {
      fetchMock.mockRejectedValue(timeoutError());
      expect(await sends()).toBe(1);
      // The auth client reports the same wait with another name.
      fetchMock.mockReset();
      fetchMock.mockRejectedValue(new DOMException('signal is aborted without reason', 'AbortError'));
      expect(await sends()).toBe(1);
    });
  });
});
