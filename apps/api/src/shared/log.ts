const EMAIL = /[^\s<>()'`,;:]+@[^\s<>()'`,;]+/g;

/** Where the text of a failed query stops being ours: drizzle lists the bound values, D1 repeats one. */
const QUERY_VALUES = /\nparams:|for value/;

/** Any other text is cut sooner: `JSON.parse` quotes what it read, and a second line is often a dump. */
const QUOTED_OR_SECOND_LINE = /\n|"|for value/;

/**
 * What a message may say in the logs: the reason of a failure, never the data it was handling. An
 * error it does not know loses detail, because writing less is the safe mistake.
 */
export function safeMessage(message: string): string {
  const end = message.startsWith('Failed query: ') ? QUERY_VALUES : QUOTED_OR_SECOND_LINE;
  return (message.split(end, 1)[0] ?? '').trimEnd().replace(EMAIL, '[email]');
}

const STACK_FRAMES = 10;
const MAX_CAUSES = 3;

/** The `at …` lines alone: a stack starts by repeating the message, values included. */
function stackFrames({ stack, message }: Error): string[] | undefined {
  const start = stack?.indexOf(message) ?? -1;
  if (!stack || start === -1) return undefined;
  const lines = stack.slice(start + message.length).split('\n');
  return lines
    .map((line) => line.trim())
    .filter((line) => line.startsWith('at '))
    .slice(0, STACK_FRAMES);
}

/** Its own fields stay out (`params` on a query error), so a new library cannot add one to the logs. */
function serializeCause(error: Error, depth = 0): object {
  return {
    name: error.name,
    message: safeMessage(error.message),
    ...(error.cause instanceof Error && depth < MAX_CAUSES && { cause: serializeCause(error.cause, depth + 1) }),
  };
}

const serializeError = (error: Error) => ({ ...serializeCause(error), stack: stackFrames(error) });

/**
 * Runs on every value of a line, however deep, so an error inside an object or a list is cleaned too.
 * It reads `this[key]` because an error with a `toJSON` of its own arrives here already converted.
 */
function cleanErrors(this: Record<string, unknown>, key: string, value: unknown): unknown {
  const original = this[key];
  if (original instanceof Error) return serializeError(original);
  // Whatever was thrown without being an error can hold anything: only its type is known to be safe.
  if (key === 'error' && original !== undefined) return { name: typeof original };
  return value;
}

/** Minimal structured JSON logger for Worker/runtime events. */
function emit(level: 'info' | 'error', write: (line: string) => void, event: string, fields: Record<string, unknown>) {
  write(JSON.stringify({ level, event, timestamp: new Date().toISOString(), ...fields }, cleanErrors));
}

export const log = {
  /** Facts a later session reads as a timeline, such as the start and the end of a long fetch. */
  info(event: string, fields: Record<string, unknown> = {}) {
    emit('info', console.log, event, fields);
  },
  error(event: string, fields: Record<string, unknown> = {}) {
    emit('error', console.error, event, fields);
  },
};

/** A request path for the logs: Better Auth puts the token of a reset link in the path itself. */
export const safePath = (path: string) => path.replace(/(\/reset-password\/).+/, '$1:token');
