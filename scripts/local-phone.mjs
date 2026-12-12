import { existsSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { once } from 'node:events'
import { join } from 'node:path'
import { preview } from 'vite'
import { root } from './local-compose.mts'
import { startMedia } from './local-media.mjs'
import { phoneCertificate } from './phone-certificate.mjs'
import { phoneProbe } from './phone-probe.mjs'
import { phoneSettings } from './phone-settings.mjs'
import { createObjectStorage } from '../server/src/storage/object-storage.ts'

const { host, directory, appOrigin, appPort, storagePort, certificatePort, apiPort, storage } = phoneSettings(process.env)
const storageOrigin = new URL(storage.S3_SIGNING_ENDPOINT)
const certificate = phoneCertificate(directory, host)
const tls = { key: certificate.key, cert: certificate.cert }

startMedia({...process.env, APP_URL: appOrigin}, storage.S3_SIGNING_ENDPOINT, String(apiPort))

const s3Proxy = https.createServer(tls, (req, res) => {
  if (req.headers.host !== storageOrigin.host ||
      !req.url.startsWith('/' + storage.S3_BUCKET + '/') ||
      !['GET', 'HEAD', 'PUT', 'OPTIONS'].includes(req.method)) {
    res.writeHead(403).end()
    return
  }
  // SigV4 covers the original Host (including the port), path and query.
  // Forward the storage request without the app cookie or other browser credentials.
  const headers = { host: req.headers.host }
  for (const name of ['content-type', 'content-length', 'origin', 'range', 'access-control-request-method', 'access-control-request-headers']) {
    if (req.headers[name] !== undefined) headers[name] = req.headers[name]
  }
  const upstream = http.request(storage.S3_ENDPOINT, { method: req.method, path: req.url, headers }, (response) => {
    res.writeHead(response.statusCode, response.headers)
    response.on('error', () => res.destroy())
    response.pipe(res)
  })
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502)
    res.end()
  })
  res.on('close', () => upstream.destroy())
  req.on('error', () => upstream.destroy())
  req.pipe(upstream)
})
s3Proxy.listen(storagePort, host)
await once(s3Proxy, 'listening')

const publicCertificate = http.createServer((req, res) => {
  if (req.method !== 'GET' || req.url !== '/bingo-root.cer') return res.writeHead(404).end()
  res.writeHead(200, { 'Content-Type': 'application/x-x509-ca-cert', 'Cache-Control': 'no-store' })
  res.end(certificate.rootCertificate.raw)
})
publicCertificate.listen(certificatePort, host)
await once(publicCertificate, 'listening')

const signer = createObjectStorage(storage)
await preview({
  configFile: false, root: join(root, 'client'),
  plugins: [{
    name: 'local-phone-probe',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const asset = req.url.split('?')[0]
        if (/^\/assets\/libheif-bundle-[\w-]+\.mjs$/.test(asset) && existsSync(join(root, 'client/dist', asset))) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
        }
        next()
      })
      server.middlewares.use('/phone-check', phoneProbe(appOrigin, storage, signer))
    },
  }],
  preview: {
    host, port: appPort, strictPort: true, https: tls,
    proxy: { '/api': 'http://127.0.0.1:' + apiPort },
  },
})
console.log('Public root certificate: http://' + host + ':' + certificatePort + '/bingo-root.cer')
console.log('SHA-256 fingerprint: ' + certificate.rootCertificate.fingerprint256)
console.log('App: ' + appOrigin + '/')
console.log('Phone probe ready at ' + appOrigin + '/phone-check/')
