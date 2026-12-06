import type { MCPToolContext } from '@tanstack/ai-mcp/server'
import type { Db } from '../../db'
import type { Locale } from '../../shared/locale'
import type { DocumentBucket } from '../documents/document-bucket'
import type { PushConfig } from '../push/push-config'
import type { WaitUntil } from '../push/send-push'

/** What every MCP tool receives on ctx.context. Filled per request in mcp.routes.ts. */
export type McpContext = MCPToolContext<{
  db: Db
  userId: string
  locale: Locale
  push: PushConfig | null
  waitUntil?: WaitUntil
  documents: DocumentBucket
}>
