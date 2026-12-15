import { readFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import os from 'node:os'
import { join } from 'node:path'
import { TLSSocket } from 'node:tls'

// Keep TLS on loopback. Simulate the peer and a second host interface in
// the disposable launcher without trusting any browser-supplied headers.
Object.defineProperty(TLSSocket.prototype, 'remoteAddress', {
  get() { return readFileSync(join(process.env.NETWORK_PROTOTYPE_DIR, 'peer.txt'), 'utf8') },
})
os.networkInterfaces = () => ({Ethernet: [{address: '192.168.0.2'}]})
syncBuiltinESMExports()
