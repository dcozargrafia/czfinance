import { Hono } from 'hono'
import type { AppEnv } from '../../app-env.ts'
import { requireSession } from '../auth/require-session.ts'
import { exportMovementsCsv } from './export-movements-csv.ts'
import { exportUserData } from './export-user-data.ts'

/** The date in a download's filename: UTC, so the name matches the export's own `exportedAt`. */
const dateStamp = (now: Date) => now.toISOString().slice(0, 10)

const attachment = (name: string) => `attachment; filename="${name}"`

export const userDataRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get('/export', async (c) => {
    const now = new Date()
    const data = await exportUserData(c.var.db, c.var.userId, now)
    return c.body(JSON.stringify(data), 200, {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': attachment(`czfinance-export-${dateStamp(now)}.json`),
    })
  })
  .get('/export/movements.csv', async (c) => {
    const csv = await exportMovementsCsv(c.var.db, c.var.userId, c.var.locale)
    return c.body(csv, 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': attachment(`czfinance-movements-${dateStamp(new Date())}.csv`),
    })
  })
