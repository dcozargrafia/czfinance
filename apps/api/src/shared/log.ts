function serializeError(error: unknown) {
  if (error instanceof Error) {
    return { name: error.name, message: error.message }
  }
  return error
}

function serializeFields(fields: Record<string, unknown>) {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue
    out[key] = value instanceof Error ? serializeError(value) : value
  }
  return out
}

/** Minimal structured JSON logger for Worker/runtime error events. */
export const log = {
  error(event: string, fields: Record<string, unknown> = {}) {
    console.error(
      JSON.stringify({
        level: 'error',
        event,
        timestamp: new Date().toISOString(),
        ...serializeFields(fields),
      }),
    )
  },
}
