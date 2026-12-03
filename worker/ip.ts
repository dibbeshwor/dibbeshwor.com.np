// https://www.cloudflare.com/ips/
const CF_V4 = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18',
  '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
  '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
]
const CF_V6 = ['2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32']

const v4 = (ip: string) => ip.split('.').reduce((n, o) => (n << 8) + Number(o), 0) >>> 0
const inV4 = (ip: string, cidr: string) => {
  const [base, bits] = cidr.split('/')
  const mask = Number(bits) === 0 ? 0 : (~0 << (32 - Number(bits))) >>> 0
  return (v4(ip) & mask) === (v4(base) & mask)
}

function v6Bits(ip: string): bigint {
  const [head, tail = ''] = ip.toLowerCase().split('::')
  const h = head ? head.split(':') : []
  const t = tail ? tail.split(':') : []
  const parts = ip.includes('::') ? [...h, ...Array(8 - h.length - t.length).fill('0'), ...t] : h
  return parts.reduce((n, p) => (n << 16n) + BigInt(parseInt(p || '0', 16)), 0n)
}
const inV6 = (ip: string, cidr: string) => {
  const [base, bits] = cidr.split('/')
  const shift = 128n - BigInt(bits)
  return v6Bits(ip) >> shift === v6Bits(base) >> shift
}

const isV4 = (ip: string) => /^\d+\.\d+\.\d+\.\d+$/.test(ip)

export const isCloudflareIp = (ip: string) => (isV4(ip) ? CF_V4.some((c) => inV4(ip, c)) : CF_V6.some((c) => inV6(ip, c)))

export function isPrivateIp(ip: string): boolean {
  if (isV4(ip)) {
    return ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24',
      '192.168.0.0/16', '198.18.0.0/15', '224.0.0.0/3'].some((c) => inV4(ip, c))
  }
  return ['::/127', '::ffff:0:0/96', 'fc00::/7', 'fe80::/10', 'ff00::/8'].some((c) => inV6(ip, c))
}
