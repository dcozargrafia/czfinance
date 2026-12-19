import type { VapidKeys } from '@block65/webcrypto-web-push';
import type { MCPToolContext } from '@tanstack/ai-mcp/server';
import type { Db } from '../db';
import type { Locale } from './locale';

/** Narrow R2 capability passed to document tools without leaking Worker `R2Bucket` into `AppType`. */
export type DocumentBucket = {
  put(key: string, value: Blob, options: { httpMetadata: { contentType: string } }): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream } | null>;
  delete(key: string): Promise<void>;
};

/** Narrow VAPID config: the whole Worker env carries auth secrets and must not reach MCP tool context. */
export type PushConfig = VapidKeys;

export type WaitUntil = (task: Promise<void>) => void;

/** What every MCP tool receives on ctx.context. Filled per request in features/mcp/mcp.routes.ts. */
export type McpContext = MCPToolContext<{
  db: Db;
  userId: string;
  locale: Locale;
  push: PushConfig | null;
  waitUntil?: WaitUntil;
  documents: DocumentBucket;
}>;
