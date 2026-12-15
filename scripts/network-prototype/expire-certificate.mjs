import { existsSync } from 'node:fs'
import { join } from 'node:path'

// Advance only the disposable launcher's wall clock past its one-day certificate.
const now = Date.now
const advance = join(process.env.NETWORK_PROTOTYPE_DIR, 'tomorrow')
Date.now = () => now() + (existsSync(advance) ? 2 * 86400000 : 0)
