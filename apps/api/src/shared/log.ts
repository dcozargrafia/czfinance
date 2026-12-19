function serializeError(error: unknown) {
  if (error instanceof Error) {
    return { name: error.name, message: error.message };
  }
  return error;
}

function serializeFields(fields: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    out[key] = value instanceof Error ? serializeError(value) : value;
  }
  return out;
}

/** Minimal structured JSON logger for Worker/runtime events. */
function emit(level: 'info' | 'error', write: (line: string) => void, event: string, fields: Record<string, unknown>) {
  write(JSON.stringify({ level, event, timestamp: new Date().toISOString(), ...serializeFields(fields) }));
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
