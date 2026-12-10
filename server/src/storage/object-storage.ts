import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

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
    signUpload(key: string) {
      return getSignedUrl(signer, new PutObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 300 })
    },
    async readObject(key: string): Promise<Uint8Array> {
      const object = await reader.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
      if (!object.Body) throw new Error('Storage returned no object body.')
      return object.Body.transformToByteArray()
    },
    close() {
      reader.destroy()
      signer.destroy()
    },
  }
}
