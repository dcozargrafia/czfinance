import type { Context, Env } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { validator } from 'hono/validator';
import { z } from 'zod';
import { AppError, asAppError, ERROR_CODES, errorMessage, found, type ErrorCode } from './errors.ts';
import type { Locale } from './locale.ts';
import { log, safePath } from './log.ts';

export { AppError, ERROR_CODES, errorMessage, found, type ErrorCode };

/** Renders every error as `{ code, message }`, with the message in the request's language. */
export function onError<E extends Env & { Variables: { locale: Locale; requestId?: string } }>(
  err: Error,
  c: Context<E>,
) {
  const locale: Locale = c.get('locale') ?? 'en';
  const known = asAppError(err);
  if (known) {
    return c.json(
      { code: known.code, message: errorMessage(known.code, locale), issues: known.issues },
      known.status as ContentfulStatusCode,
    );
  }
  log.error('http.unhandled_error', {
    requestId: c.get('requestId'),
    method: c.req.method,
    path: safePath(c.req.path),
    error: err,
  });
  return c.json({ code: 'internal' as const, message: errorMessage('internal', locale) }, 500);
}

/** Validates a JSON body with a zod schema; invalid input becomes AppError('invalid_input'). */
export const jsonBody = <T extends z.ZodType>(schema: T) => validator('json', (value) => parseOrThrow(schema, value));

/** Validates a multipart form; the file arrives as a File, the rest as strings. */
export const formBody = <T extends z.ZodType>(schema: T) => validator('form', (value) => parseOrThrow(schema, value));

/**
 * Validates query parameters with the use case's own schema. Query values arrive as strings, so
 * number and boolean fields (including optional, nullable, and defaulted wrappers) are converted
 * here at the edge and schemas keep their real types (which MCP tools also advertise). Repeated
 * array values are rejected with `invalid_input`.
 */
export const queryParams = <T extends z.ZodObject>(schema: T) =>
  validator('query', (value: Record<string, string | string[]>) => parseOrThrow(schema, coerceQuery(schema, value)));

function unwrapQueryField(field: unknown): unknown {
  let current = field;
  while (current instanceof z.ZodOptional || current instanceof z.ZodNullable || current instanceof z.ZodDefault) {
    current = current.unwrap();
  }
  return current;
}

export function coerceQuery(schema: z.ZodObject, query: Record<string, string | string[]>) {
  return Object.fromEntries(
    Object.entries(query).map(([key, raw]) => {
      if (Array.isArray(raw)) {
        throw new AppError('invalid_input', 400, [{ path: [key], message: 'Expected a single query parameter value' }]);
      }
      const inner = unwrapQueryField(schema.shape[key]);
      if (inner instanceof z.ZodNumber && raw !== '' && !Number.isNaN(Number(raw))) return [key, Number(raw)];
      if (inner instanceof z.ZodBoolean && (raw === 'true' || raw === 'false')) return [key, raw === 'true'];
      return [key, raw];
    }),
  );
}

function parseOrThrow<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AppError('invalid_input', 400, parsed.error.issues);
  return parsed.data;
}
