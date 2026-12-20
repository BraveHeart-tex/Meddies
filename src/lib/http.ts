import { ApplicationError } from './application-error'
import { reportFailure } from './failure-report'

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** Maps a failure to its response. Every 503 is reported once; expected codes never are. */
export function failure(error: unknown, event: string) {
  if (error instanceof ApplicationError) {
    if (error.status === 503) reportFailure(error, event)
    return json({ error: error.code }, error.status)
  }
  console.error(event)
  reportFailure(error, event)
  return json({ error: 'unavailable' }, 503)
}

export function mutationGuard(request: Request): Response | undefined {
  // Cookie-authenticated mutations require an exact same-origin browser request.
  if (request.headers.get('origin') !== new URL(request.url).origin)
    return json({ error: 'forbidden' }, 403)
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
    return json({ error: 'validation' }, 415)
}
