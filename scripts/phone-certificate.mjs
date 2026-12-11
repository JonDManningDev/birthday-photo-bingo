import { X509Certificate, randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

export function phoneCertificate(directory, host) {
  const target = join(directory, 'phone-tls-' + host)
  if (!existsSync(target)) {
    mkdirSync(directory, { recursive: true })
    const temporary = mkdtempSync(join(directory, 'phone-tls-setup-'))
    const gitOpenSSL = join(process.env.ProgramFiles ?? 'C:/Program Files', 'Git', 'usr', 'bin', 'openssl.exe')
    const executable = process.env.BINGO_OPENSSL ?? (existsSync(gitOpenSSL) ? gitOpenSSL : 'openssl')
    const openssl = (args) => execFileSync(executable, args, { cwd: temporary, stdio: ['ignore', 'ignore', 'pipe'] })
    try {
      openssl(['req', '-x509', '-newkey', 'rsa:3072', '-nodes', '-sha256', '-days', '90',
        '-subj', '/CN=Birthday Photo Bingo Home ' + randomBytes(4).toString('hex'),
        '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-addext', 'keyUsage=critical,keyCertSign,cRLSign',
        '-keyout', 'root.key', '-out', 'root.pem'])
      openssl(['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-subj', '/CN=' + host,
        '-addext', 'basicConstraints=critical,CA:FALSE', '-addext', 'keyUsage=critical,digitalSignature,keyEncipherment',
        '-addext', 'extendedKeyUsage=serverAuth', '-addext', 'subjectAltName=IP:' + host,
        '-keyout', 'server.key', '-out', 'server.csr'])
      openssl(['x509', '-req', '-in', 'server.csr', '-CA', 'root.pem', '-CAkey', 'root.key', '-set_serial', '2',
        '-sha256', '-days', '90', '-copy_extensions', 'copy', '-out', 'server.pem'])
      unlinkSync(join(temporary, 'root.key'))
      unlinkSync(join(temporary, 'server.csr'))
      renameSync(temporary, target)
    } finally {
      rmSync(temporary, { recursive: true, force: true })
    }
  }
  const rootCertificate = new X509Certificate(readFileSync(join(target, 'root.pem')))
  if (Date.parse(rootCertificate.validTo) <= Date.now()) throw new Error('The rehearsal certificate has expired. See the phone setup guide to renew it.')
  return { rootCertificate, key: readFileSync(join(target, 'server.key')), cert: readFileSync(join(target, 'server.pem')) }
}
