import { randomBytes } from 'node:crypto'
import { PutBucketCorsCommand, S3Client } from '@aws-sdk/client-s3'
import { phoneSettings } from './phone-settings.mjs'

export async function configurePhoneCors(garage) {
  const { appOrigin, storage } = phoneSettings(process.env)
  const bucket = garage('GetBucketInfo', { globalAlias: storage.S3_BUCKET })
  // CORS is an owner operation. Keep the application's normal key read/write only.
  const credentials = {
    accessKeyId: 'GK' + randomBytes(12).toString('hex'),
    secretAccessKey: randomBytes(32).toString('hex'),
  }
  const client = new S3Client({
    region: storage.S3_REGION, endpoint: storage.S3_ENDPOINT, forcePathStyle: true, credentials,
  })
  garage('ImportKey', { name: 'temporary-phone-cors', ...credentials })
  try {
    garage('AllowBucketKey', { bucketId: bucket.id, accessKeyId: credentials.accessKeyId, permissions: { owner: true } })
    await client.send(new PutBucketCorsCommand({
      Bucket: storage.S3_BUCKET,
      CORSConfiguration: { CORSRules: [{
        AllowedOrigins: [appOrigin], AllowedMethods: ['PUT', 'GET'], AllowedHeaders: ['content-type'],
      }] },
    }))
    console.log('Garage permits browser uploads from ' + appOrigin)
  } finally {
    client.destroy()
    garage('DeleteKey', { id: credentials.accessKeyId })
  }
}
