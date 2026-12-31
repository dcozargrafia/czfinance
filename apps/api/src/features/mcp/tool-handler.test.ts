import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { ToolExecutionContext } from '@tanstack/ai';
import { toolDefinition } from '@tanstack/ai';
import { createMCPServer, ToolInputRequiredError } from '@tanstack/ai-mcp/server';
import { DrizzleQueryError } from 'drizzle-orm';
import { z } from 'zod';
import '../../test/ts-imports.ts';
import type { Locale } from '../../shared/locale.ts';
import type { McpContext } from '../../shared/mcp-context.ts';

const { AppError, errorMessage } = await import('../../shared/http.ts');
const { toolHandler, wrapMcpTools } = await import('./tool-handler.ts');

function makeCtx(locale: Locale): ToolExecutionContext<McpContext> {
  return { context: { locale } } as unknown as ToolExecutionContext<McpContext>;
}

async function callToolOverHttp(server: ReturnType<typeof createMCPServer>, name: string, locale: Locale) {
  const req = new Request('https://example.test/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: {} },
    }),
  });
  const res = await server.handle(req, { context: { locale } });
  assert.equal(res.status, 200);
  const raw = await res.text();
  const jsonText = res.headers.get('content-type')?.includes('text/event-stream')
    ? (raw
        .split('\n')
        .find((line) => line.startsWith('data: '))
        ?.slice('data: '.length) ?? '')
    : raw;
  const body = JSON.parse(jsonText) as {
    result: {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
      structuredContent?: Record<string, unknown>;
    };
  };
  return body.result;
}

test('toolHandler maps AppError to localized structured MCP errors across en and es', async () => {
  const cases = [
    { code: 'guest_not_allowed' as const, status: 403 as const },
    { code: 'document_not_found' as const, status: 404 as const },
  ];
  for (const { code, status } of cases) {
    const wrapped = toolHandler(() => {
      throw new AppError(code, status);
    });
    for (const locale of ['en', 'es'] as const) {
      const result = await wrapped({}, makeCtx(locale));
      const expected = { code, message: errorMessage(code, locale), status };
      assert.deepEqual(result, {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify(expected) }],
        structuredContent: expected,
      });
    }
  }
});

test('toolHandler preserves validation issues on AppError', async () => {
  const issues = [{ path: ['amount'], message: 'Required' }];
  const wrapped = toolHandler(() => {
    throw new AppError('invalid_input', 400, issues);
  });
  const result = await wrapped({}, makeCtx('en'));
  assert.deepEqual(result.structuredContent, {
    code: 'invalid_input',
    message: errorMessage('invalid_input', 'en'),
    status: 400,
    issues,
  });
});

test('toolHandler keeps unexpected errors opaque without leaking internal details', async () => {
  const errorLog = mock.method(console, 'error', () => {});
  try {
    const wrapped = toolHandler(() => {
      throw new Error('SECRET_DB_TOKEN=xyz');
    });
    for (const locale of ['en', 'es'] as const) {
      const result = await wrapped({}, makeCtx(locale));
      assert.equal(result.isError, true);
      assert.deepEqual(result.structuredContent, {
        code: 'internal',
        message: errorMessage('internal', locale),
        status: 500,
      });
      assert.equal(result.content[0].text.includes('SECRET_DB_TOKEN'), false);
    }
    assert.equal(errorLog.mock.callCount(), 2);
  } finally {
    errorLog.mock.restore();
  }
});

test('a tool that fails is logged by its name, without the values of its query', async () => {
  const errorLog = mock.method(console, 'error', () => {});
  try {
    const failing = {
      name: 'create_transaction',
      execute: () => {
        throw new DrizzleQueryError(
          'insert into "movement" values (?)',
          ['Rent for Ana'],
          new Error('D1_ERROR: locked'),
        );
      },
    };
    const [tool] = wrapMcpTools([failing]);
    await (tool!.execute as (args: unknown, ctx: unknown) => Promise<unknown>)({}, makeCtx('en'));
    const line = String(errorLog.mock.calls[0]?.arguments[0]);
    const entry = JSON.parse(line);
    assert.equal(entry.event, 'mcp.tool_failed');
    assert.equal(entry.tool, 'create_transaction');
    assert.equal(entry.error.cause.message, 'D1_ERROR: locked');
    assert.equal(line.includes('Rent for Ana'), false);
  } finally {
    errorLog.mock.restore();
  }
});

test('toolHandler re-throws ToolInputRequiredError for MCP elicitation', async () => {
  const wrapped = toolHandler(() => {
    throw new ToolInputRequiredError({ message: 'Need confirmation' });
  });
  await assert.rejects(() => wrapped({}, makeCtx('en')), ToolInputRequiredError);
});

test('wrapMcpTools preserves structured localized AppError over createMCPServer HTTP transport', async () => {
  const tools = wrapMcpTools([
    toolDefinition({
      name: 'fail_guest',
      description: 'Test guest error',
      inputSchema: z.object({}),
    }).server<McpContext>(() => {
      throw new AppError('guest_not_allowed', 403);
    }),
    toolDefinition({
      name: 'fail_document',
      description: 'Test document error',
      inputSchema: z.object({}),
    }).server<McpContext>(() => {
      throw new AppError('document_not_found', 404);
    }),
  ]);
  const server = createMCPServer({ name: 'test', version: '0.0.0', tools });

  for (const [name, code, status] of [
    ['fail_guest', 'guest_not_allowed', 403],
    ['fail_document', 'document_not_found', 404],
  ] as const) {
    for (const locale of ['en', 'es'] as const) {
      const result = await callToolOverHttp(server, name, locale);
      assert.equal(result.isError, true);
      const expected = { code, message: errorMessage(code, locale), status };
      assert.deepEqual(result.structuredContent, expected);
      assert.deepEqual(JSON.parse(result.content[0]!.text), expected);
    }
  }
});
