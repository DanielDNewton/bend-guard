// The file of a private key holds its public half too, and that one is needed on
// servers. With real keys: the public half stays readable, the private one does not.
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { test } from 'node:test'
import { blank, learn } from '../hooks/wall.ts'

const field = bytes => Buffer.concat([Buffer.from([0, 0, bytes.length >> 8, bytes.length & 255]), bytes])
// A number that would begin with a one as its first bit has a zero byte in front.
const number = bytes => field(bytes[0] > 127 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes)
function sshLine(publicKey) {
  const jwk = publicKey.export({ format: 'jwk' })
  const [e, n, x, y] = [jwk.e, jwk.n, jwk.x, jwk.y].map(s => Buffer.from(s ?? '', 'base64url'))
  const [name, ...parts] = jwk.kty === 'RSA' ? ['ssh-rsa', number(e), number(n)] : ['ecdsa-sha2-nistp256', field(Buffer.from('nistp256')), field(Buffer.concat([Buffer.from([4]), x, y]))]
  return `${name} ${Buffer.concat([field(Buffer.from(name)), ...parts]).toString('base64')} ann@pc`
}

// KEYS: so many times more keys.
const times = Number(process.env.KEYS ?? 1)
for (const [kind, options, types] of [['rsa', { modulusLength: 2048 }, ['pkcs1', 'pkcs8']], ['rsa', { modulusLength: 4096 }, ['pkcs1']], ['ec', { namedCurve: 'P-256' }, ['sec1', 'pkcs8']]])
  test(`${kind} ${Object.values(options)[0]}: ${types.join(' and ')}`, () => {
    for (let i = 0; i < (kind === 'ec' ? 200 : 2) * times; i++) {
      const { privateKey, publicKey } = generateKeyPairSync(kind, options)
      for (const type of types) {
        const file = privateKey.export({ type, format: 'pem' })
        const known = learn([{ name: 'keys/id', text: file }])
        for (const shown of [publicKey.export({ type: 'spki', format: 'pem' }), sshLine(publicKey)]) assert.equal(blank(shown, known), shown)
        // The private number stands at the end, in the short file of the other kind at the start.
        // A few signs in front of it can stay, such as a word or the end of the public half.
        const lines = file.split('\n').slice(1, -2)
        for (const line of kind === 'ec' ? [lines[0]] : lines.slice(-6)) assert.match(blank(line, known), /^.{0,11}\[keys\/id: not for Claude\]$/)
      }
    }
  })
