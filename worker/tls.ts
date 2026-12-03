/**
 * Just enough TLS to ask a server one question: which key-exchange group will you
 * pick? We send a ClientHello and read the ServerHello (or HelloRetryRequest, or
 * alert). Nothing is decrypted and the handshake is never finished, so no TLS
 * library is needed and this runs anywhere a raw TCP socket does.
 */

export const GROUP = {
  X25519MLKEM768: 0x11ec,
  SecP256r1MLKEM768: 0x11eb,
  SecP384r1MLKEM1024: 0x11ed,
  X25519: 0x001d,
  P256: 0x0017,
  P384: 0x0018,
} as const

export const HYBRID = new Set<number>([GROUP.X25519MLKEM768, GROUP.SecP256r1MLKEM768, GROUP.SecP384r1MLKEM1024])

const NAMES: Record<number, string> = {
  0x11ec: 'X25519MLKEM768', 0x11eb: 'SecP256r1MLKEM768', 0x11ed: 'SecP384r1MLKEM1024',
  0x001d: 'X25519', 0x001e: 'X448', 0x0017: 'P-256', 0x0018: 'P-384', 0x0019: 'P-521',
  0x0100: 'ffdhe2048', 0x0101: 'ffdhe3072',
}
export const groupName = (g: number) => NAMES[g] ?? `0x${g.toString(16).padStart(4, '0')}`

const TLS13 = 0x0304
const TLS12 = 0x0303
export const versionName = (v: number) => ({ 0x0304: 'TLSv1.3', 0x0303: 'TLSv1.2', 0x0302: 'TLSv1.1', 0x0301: 'TLSv1' })[v] ?? `0x${v.toString(16)}`

// SHA-256("HelloRetryRequest"), the fixed random of an HRR (RFC 8446 §4.1.3)
const HRR_RANDOM = 'cf21ad74e59a6111be1d8c021e65b891c2a211167abb8c5e079e09e2c8a8339c'

const CIPHERS = [
  0x1301, 0x1302, 0x1303, // TLS 1.3
  0xc02b, 0xc02f, 0xc02c, 0xc030, 0xcca9, 0xcca8, 0xc013, 0xc014, 0x009c, 0x009d, 0x002f, 0x0035, // TLS 1.2
]
const SIGALGS = [0x0403, 0x0804, 0x0401, 0x0503, 0x0805, 0x0501, 0x0806, 0x0601, 0x0807, 0x0201]

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff]
const u24 = (n: number) => [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]
const vec8 = (b: ArrayLike<number>) => [b.length, ...Array.from(b)]
const vec16 = (b: ArrayLike<number>) => [...u16(b.length), ...Array.from(b)]
const ext = (type: number, body: number[]) => [...u16(type), ...vec16(body)]

/**
 * A real ML-KEM-768 encapsulation key (FIPS 203), generated once with OpenSSL 3.5.
 * Servers encapsulate to it and we never decapsulate, so reusing one public key is
 * fine and its private half was discarded. Some servers reject synthetic keys, so it
 * has to be a genuine one.
 */
const MLKEM768_EK_B64 = 'r0kPTPoc6qcyR9Yy61vB3AWYfriZ20tRnvFLH3CJ76A8seh5rWiq8NOkXQm2KUZmtaClLrWoWnxRbASFdyVpRRUjlFGvNpNQfZxkS/hspBPPFPc0JSMadXGscnSk+mLKsaeWCgGQZzAtxae7GcwNoTOynhip/mGvCFqYZeN7eqaPp7JET8dXzzSWzONvaPSnP3OYnXZPXElp++o6tEWAxjOdHPoD5agOwJIiGIBaGccRNzxM+ilG4LGoH3F0srar6BAZozS4KWO6IkaL7oFVcrBxm7kKHuewzRRKV0sgiECmxtRKCtHBSVG+7utaiZrGO8kpgGw8jjIjbfOnbqueVCGC4qhEnaR1AQZlP6vOQByyd3mlqUSJqIPHLxUYy6xcoOi0z6oOAyJuXXN/YMknrFS3HQQI5tO7LDd957JLCaGGDgUyT0rMjMBAaDTGyPk6IRfF4KMUG+qcmRJ39Sa6dpQJyggayJx3RjQDWZMCL/EW83N58JQyFyURLnEY6FGYIvdMJ5NDCJgRxAclIsmlJ9sKKAwEzGOMB9dJoXAAt6G7x0I+AAeDWUEJurEiRAfFSVHBL5y5G4lFJAQpM8BM/JuIC0i/ZTeTklXEVmaqvZxtwrZ3SopkEJp7UNJOq2inXeaOzfS6a7OD3JQ7PVcPbEoGdNB+MoK2O4dJ50eyjAE98VlZXsQNIbJ+TlSbifp27wODfTCYBfOIC2tuAZtaiDcDwxI9nEdKBqe0ADCp9HzE3kArxxyawdBpitQq6cEwoRXCOIcfk1NC2KsMZCKg8lE7p3gZ7Ycdt5nMjEET2Nq89cg5NOYPdbCQBUZ6E0rKfvlB7XoM0JPOXFeencGaOoFSftJFp3xaS/TBysEwa/hmyfg21QmPytFqgwUz5JoBT0me/tR2sXNUu/xZKbsHN1tPMagMOHd6gdkMQ4gTd2Zqi3gN79a5rNGxP4SHvPpKk5LKeieBmxFaYBevpfx9mWweShA4l/izoYA3zPkc36q0BbpOwgGNyOMSfHeyuJfBz6VU/zplXla/uEaoBte7cNOU29IiXkIEkKbHbgtB0MLF9XhjbHElRcqD+OQAhjcZH/OWGlBkREMVvnIEkPOmcNUslcIHobUY3+W0E1s4xscrhXuGcZibk+dZbgmdoTMuDyQNpaSMSqawjsyaEFIvpaQn3VkpxDDPPFJi3zi65ZxKRlSrK5xUF/eT4qDJccmfxoBa/pjM0LIBsjAM81wWoSrDhSdycTJLPBOplswubbUb1lcqrRMyrbynaUBxk4yhjbmOJNe8RDCD1PGB6hdmyNSCxSsT7aME9+Kw0JjBNZI9UPmhZniza8yvDpBFE9ixHHtAjqoMY0iLtVGH3AJm0AUQVCp2kEB1ohR8cNIrPuJmUXRAMTWvVDygbTh4uZMHQKY90UoNRpErJBe4CSNgeuk8tqyLlTtFeWtvaACl8mAJBgRs/yErnEZdPfmb91KBdcBFC2IZDUYdNWvHdVHK9XahHykDawFk18uu7HSnN1Wh9NRU6fehvYhY9PiOIzKhaN/x8u0ckJ8SUA1FWKvARRF4yCDpkEIzdu8SvCHBo4M='
let ekCache: number[] | null = null
function mlkem768Ek(): number[] {
  if (!ekCache) ekCache = Array.from(atob(MLKEM768_EK_B64), (c) => c.charCodeAt(0))
  return ekCache
}

/**
 * A genuine X25519 public key (private half discarded). Random bytes don't work:
 * strict stacks such as Microsoft's SymCrypt reject points that aren't on the curve.
 */
const X25519_PUB_HEX = 'eb30786ecc24aa858e0c67cbb915c3d684ee1969ada96ebf5d2bf7275e93606d'
const x25519Pub = () => X25519_PUB_HEX.match(/../g)!.map((h) => parseInt(h, 16))

function keyShare(group: number): number[] {
  switch (group) {
    case GROUP.X25519MLKEM768: return [...mlkem768Ek(), ...x25519Pub()] // ML-KEM first, then X25519
    case GROUP.X25519: return x25519Pub()
    default: throw new Error(`no key share generator for ${groupName(group)}`)
  }
}

export interface HelloOptions {
  host: string
  groups: number[]
  shares: number[]
  versions: number[]
}

export function clientHello({ host, groups, shares, versions }: HelloOptions): Uint8Array {
  const sni = new TextEncoder().encode(host)
  const isIp = /^[\d.]+$|:/.test(host)
  const shareBytes = shares.flatMap((g) => [...u16(g), ...vec16(keyShare(g))])
  const extensions = [
    ...(isIp ? [] : ext(0x0000, vec16([0, ...vec16(sni)]))), // server_name
    ...ext(0x0017, []), // extended_master_secret
    ...ext(0xff01, [0]), // renegotiation_info
    ...ext(0x000a, vec16(groups.flatMap(u16))), // supported_groups
    ...ext(0x000b, vec8([0])), // ec_point_formats
    ...ext(0x000d, vec16(SIGALGS.flatMap(u16))), // signature_algorithms
    ...ext(0x0010, vec16([...vec8(new TextEncoder().encode('h2')), ...vec8(new TextEncoder().encode('http/1.1'))])), // ALPN
    ...ext(0x002b, vec8(versions.flatMap(u16))), // supported_versions
    ...ext(0x002d, vec8([1])), // psk_key_exchange_modes: psk_dhe_ke
    ...ext(0x0033, vec16(shareBytes)), // key_share
  ]
  const body = [
    ...u16(TLS12), ...random(32),
    ...vec8(random(32)), // legacy session id (middlebox compatibility)
    ...vec16(CIPHERS.flatMap(u16)),
    ...vec8([0]), // null compression
    ...vec16(extensions),
  ]
  const handshake = [0x01, ...u24(body.length), ...body]
  return new Uint8Array([0x16, 0x03, 0x01, ...u16(handshake.length), ...handshake])
}

export type ServerReply =
  | { kind: 'server_hello' | 'hrr'; version: number; group: number | null; cipher: number }
  | { kind: 'alert'; level: number; description: number }
  | { kind: 'garbage'; reason: string }

/** Parse the first handshake message (or alert). Returns null until enough bytes arrived. */
export function parseReply(buf: Uint8Array): ServerReply | null {
  // Reassemble handshake bytes across records; stop at an alert or non-TLS bytes.
  const hs: number[] = []
  let off = 0
  while (off + 5 <= buf.length) {
    const type = buf[off]
    const len = (buf[off + 3] << 8) | buf[off + 4]
    if (type !== 0x15 && type !== 0x16) return { kind: 'garbage', reason: 'not a TLS server' }
    // A partial record still counts: the ServerHello often sits at the start of a
    // large record that also carries the certificate chain.
    const payload = buf.subarray(off + 5, Math.min(off + 5 + len, buf.length))
    if (type === 0x15) {
      if (hs.length === 0) return { kind: 'alert', level: payload[0], description: payload[1] }
      break
    }
    hs.push(...payload)
    if (off + 5 + len > buf.length) break
    off += 5 + len
    if (hs.length >= 4) {
      const msgLen = (hs[1] << 16) | (hs[2] << 8) | hs[3]
      if (hs.length >= 4 + msgLen) break
    }
  }
  if (hs.length < 4) return null
  if (hs[0] !== 0x02) return { kind: 'garbage', reason: `unexpected handshake type ${hs[0]}` }
  const msgLen = (hs[1] << 16) | (hs[2] << 8) | hs[3]
  if (hs.length < 4 + msgLen) return null

  const m = hs.slice(4, 4 + msgLen)
  let p = 0
  const legacyVersion = (m[p] << 8) | m[p + 1]
  p += 2
  const rnd = m.slice(p, p + 32).map((b) => b.toString(16).padStart(2, '0')).join('')
  p += 32
  p += 1 + m[p] // session id
  const cipher = (m[p] << 8) | m[p + 1]
  p += 2 + 1 // cipher + compression
  let version = legacyVersion
  let group: number | null = null
  if (p + 2 <= m.length) {
    const extEnd = p + 2 + ((m[p] << 8) | m[p + 1])
    p += 2
    while (p + 4 <= extEnd) {
      const type = (m[p] << 8) | m[p + 1]
      const len = (m[p + 2] << 8) | m[p + 3]
      const d = p + 4
      if (type === 0x002b && len >= 2) version = (m[d] << 8) | m[d + 1]
      if (type === 0x0033 && len >= 2) group = (m[d] << 8) | m[d + 1]
      p = d + len
    }
  }
  return { kind: rnd === HRR_RANDOM ? 'hrr' : 'server_hello', version, group, cipher }
}

export const PROBES = {
  /** What a current browser offers: hybrid first, classical fallback, TLS 1.3 and 1.2. */
  browser: (host: string): HelloOptions => ({
    host,
    groups: [GROUP.X25519MLKEM768, GROUP.X25519, GROUP.P256, GROUP.P384],
    shares: [GROUP.X25519MLKEM768, GROUP.X25519],
    versions: [TLS13, TLS12],
  }),
  /** Small classical hello that still lists the hybrid group (server may ask for it via HRR). */
  classic: (host: string): HelloOptions => ({
    host,
    groups: [GROUP.X25519MLKEM768, GROUP.X25519, GROUP.P256, GROUP.P384],
    shares: [GROUP.X25519],
    versions: [TLS13, TLS12],
  }),
  /** Only hybrid post-quantum groups, TLS 1.3 only. */
  hybridOnly: (host: string): HelloOptions => ({
    host,
    groups: [GROUP.X25519MLKEM768, GROUP.SecP256r1MLKEM768, GROUP.SecP384r1MLKEM1024],
    shares: [GROUP.X25519MLKEM768],
    versions: [TLS13],
  }),
}

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F'

export interface CheckResult {
  host: string
  port: number
  grade: Grade
  summary: string
  tls13: boolean
  negotiated: { protocol: string; group: string | null } | null
  pqKex: { supported: boolean; group: string | null; preferredByDefault: boolean }
  via?: string
  inferred?: boolean
  error?: string
  checkedAt: string
}

export const SUMMARY: Record<Grade, string> = {
  A: 'Post-quantum key exchange negotiated by default',
  B: 'Post-quantum key exchange supported, but a classical group is preferred',
  C: 'TLS 1.3, but no post-quantum key exchange',
  D: 'No TLS 1.3, so post-quantum key exchange is impossible',
  F: 'Could not complete a TLS handshake',
}

const ALERTS: Record<number, string> = { 40: 'handshake_failure', 47: 'illegal_parameter', 70: 'protocol_version', 71: 'insufficient_security', 80: 'internal_error', 112: 'unrecognized_name' }

/** Grade from the two probe replies. Pure, so it is unit-testable. */
export function grade(host: string, port: number, browser: ServerReply | Error, hybrid: ServerReply | Error | null): CheckResult {
  const base = { host, port, checkedAt: new Date().toISOString() }
  if (browser instanceof Error || browser.kind === 'alert' || browser.kind === 'garbage') {
    const error = browser instanceof Error ? browser.message
      : browser.kind === 'alert' ? `server sent alert ${ALERTS[browser.description] ?? browser.description}` : browser.reason
    return { ...base, grade: 'F', summary: SUMMARY.F, tls13: false, negotiated: null, pqKex: { supported: false, group: null, preferredByDefault: false }, error }
  }
  const tls13 = browser.version === TLS13
  const negotiated = { protocol: versionName(browser.version), group: browser.group == null ? null : groupName(browser.group) }
  if (!tls13) {
    return { ...base, grade: 'D', summary: SUMMARY.D, tls13, negotiated, pqKex: { supported: false, group: null, preferredByDefault: false } }
  }
  if (browser.group != null && HYBRID.has(browser.group)) {
    return { ...base, grade: 'A', summary: SUMMARY.A, tls13, negotiated, pqKex: { supported: true, group: groupName(browser.group), preferredByDefault: true } }
  }
  const ok = hybrid && !(hybrid instanceof Error) && (hybrid.kind === 'server_hello' || hybrid.kind === 'hrr') && hybrid.group != null && HYBRID.has(hybrid.group)
  const g: Grade = ok ? 'B' : 'C'
  return {
    ...base, grade: g, summary: SUMMARY[g], tls13, negotiated,
    pqKex: { supported: !!ok, group: ok ? groupName((hybrid as { group: number }).group) : null, preferredByDefault: false },
  }
}
