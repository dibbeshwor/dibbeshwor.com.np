/**
 * Serves the static site from `dist/` and, for /pqready/api/* and /pqready/badge/*,
 * runs the post-quantum TLS check (see worker/probe.ts).
 */
import { check, CheckError } from './probe.ts'
import type { CheckResult, Grade } from './tls.ts'

interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> }
  PQ_LIMITER?: { limit(opts: { key: string }): Promise<{ success: boolean }> }
}

const CACHE_SECONDS = 600

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', ...extra },
  })

async function cachedCheck(target: string, origin: string, ctx: ExecutionContext): Promise<CheckResult> {
  const key = new Request(`${origin}/pqready/api/cache/${encodeURIComponent(target.toLowerCase())}`)
  const cache = caches.default
  const hit = await cache.match(key)
  if (hit) return (await hit.json()) as CheckResult
  const result = await check(target)
  ctx.waitUntil(cache.put(key, json(result, 200, { 'cache-control': `public, max-age=${CACHE_SECONDS}` })))
  return result
}

const BADGE: Record<Grade | '?', [string, string]> = {
  A: ['ready', '#257a52'], B: ['partial', '#9e6a00'], C: ['not ready', '#c24a26'], D: ['not ready', '#b3261e'],
  F: ['unreachable', '#666'], '?': ['unknown', '#666'],
}

function badge(grade: Grade | '?'): string {
  const [text, color] = BADGE[grade]
  const label = 'post-quantum'
  const lw = Math.round(label.length * 6.6 + 14)
  const rw = Math.round(text.length * 6.6 + 14)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${lw + rw}" height="20" role="img" aria-label="${label}: ${text}"><title>${label}: ${text}</title><rect width="${lw}" height="20" rx="3" fill="#24262f"/><rect x="${lw}" width="${rw}" height="20" rx="3" fill="${color}"/><rect x="${lw}" width="4" height="20" fill="${color}"/><g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle"><text x="${lw / 2}" y="14">${label}</text><text x="${lw + rw / 2}" y="14">${text}</text></g></svg>`
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url)

    if (url.pathname === '/pqready/api/check') {
      if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405)
      const ip = req.headers.get('cf-connecting-ip') ?? 'unknown'
      if (env.PQ_LIMITER && !(await env.PQ_LIMITER.limit({ key: ip })).success) {
        return json({ error: 'Too many checks. Try again in a minute.' }, 429)
      }
      try {
        const result = await cachedCheck(url.searchParams.get('host') ?? '', url.origin, ctx)
        return json(result, 200, { 'cache-control': 'public, max-age=300' })
      } catch (e) {
        if (e instanceof CheckError) return json({ error: e.message }, e.status)
        return json({ error: 'The check didn’t finish. Try again in a few seconds.' }, 500)
      }
    }

    const m = url.pathname.match(/^\/pqready\/badge\/([^/]+)\.svg$/)
    if (m) {
      let grade: Grade | '?' = '?'
      try {
        grade = (await cachedCheck(decodeURIComponent(m[1]), url.origin, ctx)).grade
      } catch {
        // unknown badge
      }
      return new Response(badge(grade), {
        headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' },
      })
    }

    return env.ASSETS.fetch(req)
  },
}
