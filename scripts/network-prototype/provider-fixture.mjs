import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const zone = 'a'.repeat(32)
const record = {id: 'b'.repeat(32), name: 'trial.example.test', type: 'A', proxied: false, ttl: 60, content: '192.168.1.21'}
const base = 'https://api.cloudflare.com/client/v4'
const reads = 'GET ' + base + '/user/tokens/verify\nGET ' + base + '/zones/' + zone + '/dns_records?type=A&name=trial.example.test\n'
const env = {NODE_OPTIONS: ['isolated-cloudflare.mjs', 'isolated-dns.mjs']
  .map(name => '--import=' + new URL(name, import.meta.url).href).join(' ')}
const windows = {skip: process.platform !== 'win32'}

function checkPrivate(output) {
  for (const value of ['trial-only-credential', zone, record.id]) assert.ok(!output.includes(value))
}

function provider(directory, changes = {}) {
  return writeFile(join(directory, 'provider.json'), JSON.stringify({records: [record], ...changes}))
}

function setup(directory, expected = 0, remove = false) {
  const npm = process.env.npm_execpath ?? resolve(process.execPath, '../node_modules/npm/bin/npm-cli.js')
  const args = [npm, 'run', 'prototype:cloudflare']
  if (remove) args.push('--', 'remove')
  const child = spawnSync(process.execPath, args, {
    env: {...process.env, ...env, NETWORK_PROTOTYPE_DIR: directory},
    input: remove ? '' : zone + '\ntrial-only-credential\n', encoding: 'utf8', timeout: 20000,
  })
  const output = child.stdout + child.stderr
  checkPrivate(output)
  assert.equal(child.status, expected, output)
  return output
}

export { checkPrivate, env, provider, reads, record, setup, windows, zone, base }
