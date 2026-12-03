import { connect } from 'cloudflare:sockets'
import { clientHello, parseReply, grade, PROBES, SUMMARY, type CheckResult, type HelloOptions, type ServerReply } from './tls.ts'
import { isCloudflareIp, isPrivateIp } from './ip.ts'

export class CheckError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i
export const ALLOWED_PORTS = new Set([443, 8443])

export function parseTarget(input: string): { host: string; port: number } {
  const s = input.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '')
  const m = s.match(/^([^:]+)(?::(\d+))?$/)
  if (!m) throw new CheckError('Enter a domain name, like example.com')
  const host = m[1].replace(/\.$/, '')
  const port = m[2] ? Number(m[2]) : 443
  if (!HOSTNAME.test(host)) throw new CheckError('Enter a public domain name, like example.com')
  if (!ALLOWED_PORTS.has(port)) throw new CheckError('Only ports 443 and 8443 can be checked. Remove the port, or use one of those.')
  return { host, port }
}

async function resolve(host: string): Promise<string[]> {
  const ask = async (type: string) => {
    const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, {
      headers: { accept: 'application/dns-json' },
    })
    if (!r.ok) return []
    const j = (await r.json()) as { Answer?: { type: number; data: string }[] }
    return (j.Answer ?? []).filter((a) => a.type === 1 || a.type === 28).map((a) => a.data)
  }
  const [a, aaaa] = await Promise.all([ask('A'), ask('AAAA')])
  return [...a, ...aaaa]
}

async function exchange(host: string, port: number, opts: HelloOptions, timeoutMs: number): Promise<ServerReply | Error> {
  const socket = connect({ hostname: host, port })
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), timeoutMs)
  })
  try {
    await Promise.race([socket.opened, timeout])
    const writer = socket.writable.getWriter()
    await writer.write(clientHello(opts))
    writer.releaseLock()
    const reader = socket.readable.getReader()
    let buf = new Uint8Array(0)
    for (;;) {
      const { value, done } = await Promise.race([reader.read(), timeout])
      if (value) {
        const next = new Uint8Array(buf.length + value.length)
        next.set(buf)
        next.set(value, buf.length)
        buf = next
        const reply = parseReply(buf)
        if (reply) return reply
        if (buf.length > 65536) return new Error('response too large')
      }
      if (done) return parseReply(buf) ?? new Error('connection closed before the server replied')
    }
  } catch (e) {
    return e instanceof Error ? e : new Error(String(e))
  } finally {
    clearTimeout(timer)
    socket.close().catch(() => {})
  }
}

const failed = (r: ServerReply | Error) => r instanceof Error || r.kind === 'alert' || r.kind === 'garbage'

export async function check(input: string): Promise<CheckResult> {
  const { host, port } = parseTarget(input)
  const ips = await resolve(host)
  if (!ips.length) throw new CheckError(`We couldn’t find ${host} in DNS. Check the spelling and that the domain is public.`)
  if (ips.some(isPrivateIp)) throw new CheckError(`${host} points to a private network address. Enter a public domain, like example.com.`)

  // Workers can't open sockets to Cloudflare's own ranges. Cloudflare negotiates
  // X25519MLKEM768 with every supporting client on every plan, so report that,
  // clearly marked as inferred.
  if (ips.every(isCloudflareIp)) {
    return {
      host, port, grade: 'A', summary: SUMMARY.A, tls13: true,
      negotiated: { protocol: 'TLSv1.3', group: 'X25519MLKEM768' },
      pqKex: { supported: true, group: 'X25519MLKEM768', preferredByDefault: true },
      via: 'Cloudflare', inferred: true, checkedAt: new Date().toISOString(),
    }
  }

  let browser = await exchange(host, port, PROBES.browser(host), 5000)
  if (failed(browser)) browser = await exchange(host, port, PROBES.browser(host), 5000) // one retry
  if (failed(browser)) {
    // Some servers and middleboxes choke on a large post-quantum ClientHello.
    const classic = await exchange(host, port, PROBES.classic(host), 5000)
    if (!failed(classic)) browser = classic
  }
  const needHybrid = !failed(browser) && (browser as { version: number; group: number | null }).version === 0x0304
  const hybrid = needHybrid ? await exchange(host, port, PROBES.hybridOnly(host), 5000) : null
  return grade(host, port, browser, hybrid)
}
