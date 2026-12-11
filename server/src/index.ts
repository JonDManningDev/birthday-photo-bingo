import { createApp } from './app.js'
import { connectDatabase } from './database/connect.js'

import { createObjectStorage } from './storage/object-storage.js'

const port = Number(process.env.PORT ?? 3000)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535')
}

const db = process.env.DATABASE_URL ? connectDatabase(process.env.DATABASE_URL) : undefined
const storage = db && process.env.S3_ENDPOINT ? createObjectStorage(process.env) : undefined
const app = createApp(db, storage)
if (storage) app.addHook('onClose', async () => storage.close())
if (db) app.addHook('onClose', () => db.destroy())
try {
  const address = await app.listen({ host: process.env.HOST ?? '127.0.0.1', port })
  console.log(`API listening at ${address}`)
} catch (error) {
  await app.close()
  throw error
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => { void app.close() })
}
