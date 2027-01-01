import { mock } from 'node:test';

/** Runs something and returns what it answered with every line written to the console meanwhile. */
export async function logged<T>(run: () => T | Promise<T>) {
  const mocks = (['log', 'warn', 'error'] as const).map((level) => mock.method(console, level, () => {}));
  try {
    const result = await run();
    const calls = mocks.flatMap(({ mock: { calls } }) => calls.map((call) => call.arguments as unknown[]));
    return { result, lines: calls.map((args) => args.map(String).join(' ')) };
  } finally {
    for (const { mock: method } of mocks) method.restore();
  }
}
