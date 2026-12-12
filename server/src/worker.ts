import { run } from 'graphile-worker'
import { connectDatabase } from './database/connect.js'
import { processPhoto } from './photo-renditions/process-photo.js'
import { cleanupPhotoUploads } from './photo-uploads/cleanup.js'
import { createObjectStorage } from './storage/object-storage.js'

const connectionString = process.env.WORKER_DATABASE_URL
if (!connectionString) throw new Error('Missing WORKER_DATABASE_URL.')
const storage = createObjectStorage(process.env)
const db = connectDatabase(connectionString)
try {
  const runner = await run({
    connectionString, concurrency: 1,
    crontab: '*/15 * * * * cleanup_photo_uploads ?priority=10&max=4',
    taskList: {process_photo: processPhoto(db, storage), cleanup_photo_uploads: cleanupPhotoUploads(db, storage)},
  })
  await runner.promise
} finally {
  storage.close()
  await db.destroy()
}
