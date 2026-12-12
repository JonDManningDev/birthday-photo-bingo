import type { Readable } from 'node:stream'
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, paginateListObjectsV2, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

export class PhotoTooLarge extends Error {}

/** The server reads private objects and signs short-lived PUT requests for the browser. */
export function createObjectStorage(settings: Record<string, string | undefined>) {
  function required(name: string): string {
    const value = settings[name]
    if (!value) throw new Error(`Missing storage setting ${name}.`)
    return value
  }

  const bucket = required('S3_BUCKET')
  const config = {
    region: required('S3_REGION'),
    credentials: {
      accessKeyId: required('S3_ACCESS_KEY_ID'),
      secretAccessKey: required('S3_SECRET_ACCESS_KEY'),
    },
    forcePathStyle: true,
    // The browser supplies the body after signing, so the presigner has no bytes to checksum.
    requestChecksumCalculation: 'WHEN_REQUIRED' as const,
  }
  const reader = new S3Client({ ...config, endpoint: required('S3_ENDPOINT') })
  const signer = new S3Client({ ...config, endpoint: required('S3_SIGNING_ENDPOINT') })
  return {
    signRead(key: string) {
      return getSignedUrl(signer, new GetObjectCommand({Bucket: bucket, Key: key, ResponseCacheControl: 'private, no-store'}), {expiresIn: 300})
    },
    signUpload(key: string) {
      return getSignedUrl(signer, new PutObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 300 })
    },
    async objectLastModified(key: string) {
      try {
        const result = await reader.send(new HeadObjectCommand({Bucket: bucket, Key: key}))
        if (!result.LastModified) throw new Error('Missing object timestamp.')
        return result.LastModified
      } catch (error) {
        if (error instanceof Error && error.name === 'NotFound') return null
        throw error
      }
    },
    async hasObject(key: string) {
      return await this.objectLastModified(key) !== null
    },
    async readObject(key: string): Promise<Uint8Array> {
      const object = await reader.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
      if (!object.Body) throw new Error('Storage returned no object body.')
      return object.Body.transformToByteArray()
    },
    async readStagedPhoto(key: string, maxBytes: number) {
      const object = await reader.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
      if (!object.Body) throw new Error('Storage returned no object body.')
      const stream = object.Body as Readable
      try {
        if ((object.ContentLength ?? 0) > maxBytes) throw new PhotoTooLarge()
        const chunks: Buffer[] = []
        let size = 0
        for await (const chunk of stream) {
          const bytes = Buffer.from(chunk)
          size += bytes.length
          if (size > maxBytes) throw new PhotoTooLarge()
          chunks.push(bytes)
        }
        return {bytes: Buffer.concat(chunks, size), contentType: object.ContentType}
      } finally {
        stream.destroy()
      }
    },
    async writeObject(key: string, body: Uint8Array, contentType: string) {
      await reader.send(new PutObjectCommand({Bucket: bucket, Key: key, Body: body, ContentType: contentType}))
    },
    async deleteObject(key: string) {
      await reader.send(new DeleteObjectCommand({Bucket: bucket, Key: key}), {abortSignal: AbortSignal.timeout(3000)})
    },
    async *listKeys(prefix: string) {
      for await (const page of paginateListObjectsV2({client: reader}, {Bucket: bucket, Prefix: prefix})) {
        const keys = page.Contents?.flatMap(object => object.Key ?? [])
        if (keys?.length) yield keys
      }
    },
    close() {
      reader.destroy()
      signer.destroy()
    },
  }
}
