// Minimal types for the Workers runtime APIs used here, so the worker typechecks
// without pulling in @cloudflare/workers-types.
declare module 'cloudflare:sockets' {
  interface Socket {
    readonly readable: ReadableStream<Uint8Array>
    readonly writable: WritableStream<Uint8Array>
    readonly opened: Promise<unknown>
    readonly closed: Promise<void>
    close(): Promise<void>
  }
  export function connect(address: { hostname: string; port: number }, options?: { secureTransport?: 'off' | 'on' | 'starttls'; allowHalfOpen?: boolean }): Socket
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void
}

interface CacheStorage {
  readonly default: Cache
}
