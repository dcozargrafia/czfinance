import type { ToolExecutionContext } from '@tanstack/ai';
import { ToolInputRequiredError } from '@tanstack/ai-mcp/server';
import { asAppError, errorMessage, type ErrorCode } from '../../shared/errors';
import type { Locale } from '../../shared/locale';
import { log } from '../../shared/log';
import type { McpContext } from '../../shared/mcp-context';

export type McpErrorPayload = {
  code: ErrorCode;
  message: string;
  status: number;
  issues?: unknown;
};

export type McpErrorResult = {
  isError: true;
  content: [{ type: 'text'; text: string }];
  structuredContent: McpErrorPayload;
};

function toMcpErrorResult(payload: McpErrorPayload): McpErrorResult {
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

/**
 * Wraps an MCP tool handler so AppError becomes a localized, structured MCP error result
 * (matching D13) and unexpected failures stay opaque (`internal`).
 */
export function toolHandler<TInput, TOutput>(
  execute: (args: TInput, ctx: ToolExecutionContext<McpContext>) => Promise<TOutput> | TOutput,
  /** The tool's name, so a failure in the logs says which one it was. */
  tool?: string,
): (args: TInput, ctx: ToolExecutionContext<McpContext>) => Promise<TOutput | McpErrorResult> {
  return async (args, ctx) => {
    try {
      return await execute(args, ctx);
    } catch (err) {
      if (err instanceof ToolInputRequiredError) throw err;
      const locale: Locale = ctx?.context?.locale ?? 'en';
      const known = asAppError(err);
      if (known) {
        const payload: McpErrorPayload = {
          code: known.code,
          message: errorMessage(known.code, locale),
          status: known.status,
          ...(known.issues !== undefined ? { issues: known.issues } : {}),
        };
        return toMcpErrorResult(payload);
      }
      log.error('mcp.tool_failed', { tool, userId: ctx?.context?.userId, error: err });
      return toMcpErrorResult({
        code: 'internal',
        message: errorMessage('internal', locale),
        status: 500,
      });
    }
  };
}

type ExecutableTool = {
  name?: string;
  execute?: (args: never, ctx: ToolExecutionContext<McpContext>) => unknown;
};

/** Wraps every tool's execute function with `toolHandler` at server registration time. */
export function wrapMcpTools<T extends readonly ExecutableTool[]>(tools: T): T {
  return tools.map((tool) => {
    const execute = tool.execute;
    if (!execute) return tool;
    return {
      ...tool,
      execute: toolHandler((args: never, ctx) => execute(args, ctx), tool.name),
    };
  }) as unknown as T;
}
