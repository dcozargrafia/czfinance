import { Hono } from 'hono';
import type { AppEnv } from '../../app-env';
import { AppError } from '../../shared/errors';
import { sourceRef } from '../accounts/source';
import { requireSession } from '../auth/require-session';
import { closeSource } from './close-source';
import { deleteSource } from './delete-source';
import { getClosingState } from './get-closing-state';
import { reopenSource } from './reopen-source';

/** The source in the path; an unknown type is a source that does not exist. */
function refOf(params: { type: string; id: string }) {
  const parsed = sourceRef.safeParse(params);
  if (!parsed.success) throw new AppError('source_not_found', 404);
  return parsed.data;
}

/** Closing, reopening and deleting happen only in the web app: no MCP tool covers them. */
export const closingRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get('/:type/:id', async (c) => c.json(await getClosingState(c.var.db, c.var.userId, refOf(c.req.param()))))
  .post('/:type/:id/close', async (c) => c.json(await closeSource(c.var.db, c.var.userId, refOf(c.req.param()))))
  .post('/:type/:id/reopen', async (c) => c.json(await reopenSource(c.var.db, c.var.userId, refOf(c.req.param()))))
  .delete('/:type/:id', async (c) => c.json(await deleteSource(c.var.db, c.var.userId, refOf(c.req.param()))));
