// The wall: what stands in a file that may not be read is taken out of every text.
// Every name, path and key in here is made up.
import { expect, test } from 'claude-code/testing'

import { type Known, blank, isEmpty, isWordy, learn, valuesOf } from '../hooks/wall.ts'

const HEX = '9f3a7c1e5b8d20464e1b6a9d0c7f3582'
const T1 = 'Zk93xQ7bLm2RtY8uPw4NcV6sJd1GhF5e'
const T2 = 'Vq71hN4cXe9Mk2TsB6rLw8YzDa3PfU5g'
const UUID = '8f14e45f-ceea-467f-ab4c-3e1d2a9b7c60'
const SEED = 'absorb ladder cotton rural velvet outdoor hazard muffin crisp trumpet gadget sunset'
const BASE62 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

const gone = (name: string) => `[${name}: not for Claude]`
const known = (files: Record<string, string>): Known => learn(Object.entries(files).map(([name, text]) => ({ name, text })))
const values = (text: string) => [...new Set(Object.values(valuesOf(text)).flat())]
const dice = (seed: number) => {
  const next = () => (seed = (seed * 48271) % 2147483647)
  const word = (n: number, abc = BASE62) => Array.from({ length: n }, () => abc[next() % abc.length]).join('')
  return { next, word }
}
const hex = (s: string) => [...s].map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('')
const reversed = (s: string) => [...s].reverse().join('')
// Every one stays as it is.
const stays = (k: Known, texts: readonly string[]) => {
  for (const text of texts) expect(blank(text, k)).toBe(text)
}

const ENV = [
  'NODE_ENV=development',
  'PORT=3000',
  'APP_NAME=shop',
  'APP_URL=http://localhost:3000',
  'DB_HOST=localhost',
  'DB_USER=wordpress',
  'DB_PASSWORD=wordpress',
  'PASSWORD_DRIVER=database',
  'PASSWORD_HASHER=bcryptjs',
  'SEED_DATA=customers',
  'JWT_SECRET=undefined',
  'PASSENGER_APP_ENV=production',
  'COMPASS_LEVEL=information',
  'SECRETS_BACKEND=kubernetes',
  'K8S_SECRET=storefront',
  'KEYBOARD_LAYOUT=international-extended',
  'TOKENIZER=sentencepiecetokenizer',
  'AUTHOR=alexandramontgomery',
  'DATABASE_URL=postgresql://storefront:storefront@localhost/storefront',
  'ADMIN_PASSWORD=Tq7#vLx!9Rm$Zb4&Kd2w',
  `API_KEY=${T1}`,
].join('\n')

const NOTES = `# The plan for spring

The launch is moved to the second week of May, because the supplier in Porto
delivers the bottles later. Nobody outside of the team hears of it before April.

- [ ] call the printer about the labels
- [ ] ask Maria for the new price list
- [x] book the hall in Lisbon

| Customer        | Discount | Reason                      |
| --------------- | -------- | --------------------------- |
| Bakery Oliveira | 22 %     | takes four pallets a month  |
| Hotel Miramar   | 17 %     | pays in advance for a year  |

See https://github.com/ann/shop and docs/architecture/overview-of-the-services.md.
`

// Every line of it is shorter than 40 characters.
const OFFER = ['Offer for Hotel Miramar', 'first price 48 000 euro', 'lowest price 41 500 euro', 'the owner is Ines Duarte', 'she wants it before June', 'do not tell the agency']
const OF_OFFER = /Miramar|price|owner|June|agency/

// ------------------------------------------------------------- the values

test('the values of a file are found in every form it has', async () => {
  const forms: Record<string, string[]> = {
    [`TOKEN=${T1}\r\nB=1`]: [T1],
    [`export TOKEN="${T1}" # made 2026`]: [T1],
    [`TOKEN=${T1} # made 2026`]: [T1],
    [`$env:TOKEN = "${T1}"`]: [T1],
    [`api-key: '${T1}'`]: [T1],
    [`//registry.npmjs.org/:_authToken=${T1}`]: [T1],
    [`machine x login y password ${T1}`]: [T1],
    [`{"address":"x","token":"${T1}","note":"plain words with spaces here"}`]: [T1],
    [`{"password":"hunter2-Lx9"}`]: ['hunter2-Lx9'],
    [`main,${T1}\nsecond,${T2}`]: [T1, T2],
    [`the key is "${T1}".`]: [T1],
    [`admin:hunter2-Lx9`]: ['hunter2-Lx9'],
    [`# the old key was ${T1}`]: [T1],
    [`MASTER_KEYS=${HEX},${T1}`]: [`${HEX},${T1}`, HEX, T1],
    ['FlyV1 fm2_lJPECAAAAAAAexample1,fm2_lJPEBBBBBBBexample2']: ['fm2_lJPECAAAAAAAexample1', 'fm2_lJPEBBBBBBBexample2'],
    [`-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQ\n${T1}\n-----END OPENSSH PRIVATE KEY-----`]: [T1],
    [`KEY="-----BEGIN PRIVATE KEY-----\\n${T1}\\n-----END PRIVATE KEY-----"\nTOKEN=${T2}`]: [T1, T2],
    // a password of words counts where the name says so, or where it is all that the file holds
    ['PASSWORD=correct-horse-battery']: ['correct-horse-battery'],
    ['correct-horse-battery\n']: ['correct-horse-battery'],
    ['the password\nblue-horse-battery-2026']: ['blue-horse-battery-2026'],
    ['minioadmin\n']: ['minioadmin'],
    ['POSTGRES_PASSWORD=x7Kq2v']: ['x7Kq2v'],
    ['DB_PASSWORD=beta-zebra7']: ['beta-zebra7'],
    // of a web address only what is secret in it
    [`RPC_URL=https://rpc.example.com/v2/${HEX}`]: [HEX],
    [`https://rpc.example.com/v2/${HEX}\n`]: [HEX],
    ['DATABASE_URL=postgres://app:p%40ssw0rd-long@db.example.com/x']: ['p%40ssw0rd-long', 'p@ssw0rd-long'],
    [`MNEMONIC="${SEED}"`]: [SEED],
    [SEED.split(' ').map((w, i) => `${i + 1}. ${w}\n`).join('')]: [SEED],
    [SEED.replace(/ /g, '\r\n')]: [SEED],
    [SEED.replace('sunset', 'monkey').replace(/ /g, '\n')]: [SEED.replace('sunset', 'monkey')],
    [`my wallet, made in 2026\n${SEED.split(' ').map((w, i) => `${i + 1}. ${w}\n`).join('')}keep it safe`]: [SEED],
    [`user: ann ${T1}`]: [T1],
    [`{"passwords": ["${T1}", "${T2}"]}`]: [T1, T2],
    [`# secret: given out once, it was ${T1}`]: [T1],
    ['$p = ConvertTo-SecureString "hunter2-Lx9" -AsPlainText -Force\n$password = ConvertTo-SecureString "correct-horse-battery" -AsPlainText']: ['correct-horse-battery', 'hunter2-Lx9'],
    ['Password: k3xv9q2mwz (for the guests)']: ['k3xv9q2mwz (for the guests)', 'k3xv9q2mwz'],
    ['fly secrets set SHOP_PASSWORD=qmzhtnwpxkrbvdjs -a app']: ['qmzhtnwpxkrbvdjs -a app', 'qmzhtnwpxkrbvdjs'],
    ['API_KEY=qwmzkpvhxtrbnlgdjcfyaeuo']: ['qwmzkpvhxtrbnlgdjcfyaeuo'],
    [`# OLD_FLY_TOKEN=${UUID}`]: [UUID],
    [`//registry.npmjs.org/:_authToken=${UUID}`]: [UUID],
    ['The password of the database is Tq7#vLx!9Rm$Zb4&Kd2w, made today']: ['Tq7#vLx!9Rm$Zb4&Kd2w'],
    ['db.example.com:5432:*:app:Tq7#vLx!9Rm$Zb4&Kd2w']: ['Tq7#vLx!9Rm$Zb4&Kd2w'],
    ['[{"name":"DB_PASSWORD","value":"Tq7#vLx!9Rm$Zb4&Kd2w"}]']: ['Tq7#vLx!9Rm$Zb4&Kd2w'],
    ['set "DB_PASSWORD=hunter2-Lx9"']: ['hunter2-Lx9'],
    [`RPC_HOST=x.n.example.com/${UUID}`]: [UUID],
    [`wallet of 2026: ${SEED}`]: [SEED],
    ['-----BEGIN PRIVATE KEY-----\nabcdefghijklmnopqrstuvwxyzABCDEF\nq1Zx8Wv3Ub5Tn7Rm9Pk2\n-----END PRIVATE KEY-----']: ['abcdefghijklmnopqrstuvwxyzABCDEF', 'q1Zx8Wv3Ub5Tn7Rm9Pk2'],
    [`DEPLOY_KEY_HOST=${T1}`]: [T1],
    ['DB_USER=hunter2-Lx9\nDB_PASSWORD=hunter2-Lx9']: ['hunter2-Lx9'],
    // several settings in a line, a label in the middle of one, a token in the place of the user
    [`Host=db.example.com;Username=postgres;Password=${T1}`]: [T1],
    [`host=db.example.com port=5432 user=postgres password=${T1}`]: [T1],
    [`export DB_HOST=localhost DB_PASSWORD=swordfish-battery9`]: ['swordfish-battery9'],
    [`{host: a.example.com, password: ${T1}}`]: [T1],
    [`Admin password: correct-horse-battery-staple`]: ['correct-horse-battery-staple'],
    [`$password = "swordfish-battery9"`]: ['swordfish-battery9'],
    [`#DB_PASSWORD=swordfish-battery9`]: ['swordfish-battery9'],
    [`REMOTE=https://ghp_${T1}@github.com/org/repo.git`]: [`ghp_${T1}`],
    [`REMOTE=https://ghp_${T1}:x-oauth-basic@github.com`]: [`ghp_${T1}`],
    [`{"publicKey":"${T2}","secretKey":"${T1}"}`]: [T1],
    // it looks like the address of a wallet, and the name says that it is a key
    ['API_KEY=rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh']: ['rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh'],
    // a seed phrase as wallets show it and people write it down
    [SEED.split(' ').map((w, i) => `${i + 1}. ${w}${i % 3 === 2 ? '\n' : ' '}`).join('')]: [SEED],
    [SEED.replace(/\b[a-z]/g, c => c.toUpperCase())]: [SEED],
    [SEED.replace(/ /g, ', ')]: [SEED],
    [`{"mnemonic": ${JSON.stringify(SEED.split(' '))}}`]: [SEED],
  }
  for (const [text, found] of Object.entries(forms)) expect([text, values(text).filter(v => !v.startsWith('"-----') && !v.startsWith('-----')).sort()]).toEqual([text, [...found].sort()])
  expect(values(`KEY=${btoa(`-----BEGIN PRIVATE KEY-----\n${T1}\n-----END PRIVATE KEY-----\n`)}`)).toContain(T1)
})

test('names, places and public values beside a key are not taken for secrets', async () => {
  const address = '0x' + 'Ab12'.repeat(10)
  const lines = [
    `ADDRESS=${address}`,
    `TOKEN_ADDRESS=${address}`,
    'TOKEN_NAME=Acme',
    'TOKEN_SUPPLY=1000000000000000000000000',
    'AUTH_MODE=password-and-device',
    'Password: unchanged',
    'NO_PROXY_BYPASS=internal-hosts',
    'SECRET_BACKEND=cloudflare',
    'passwordless: supported',
    '$Password = Read-Host -AsSecureString',
    'KEY_FILE=C:/Users/ann/keys/deploy.key',
    'PASSWORD_FILE=~/keys/password.txt',
    'SECRET_DIR=/etc/acme/keys',
    `CLOUDFLARE_ACCOUNT_ID=${HEX}`,
    `WRANGLER_ARGS=--account ${HEX}`,
    'KEY_TYPE=secp256k1',
    'KEY_NAME=worker-15',
    'KEY_ALGORITHM=aes-256-gcm',
    'TOKEN_STANDARD=erc20-permit',
    'SECRET_NAME=OPENROUTER_API_KEY',
    'POSTGRES_PASSWORD=postgres',
    'JWT_SECRET=your-secret-key',
    'SESSION_SECRET=change-me-in-production',
    'MODEL=meta-llama/llama-3.3-70b-instruct',
    'IMAGE=registry.fly.io/acme-shop:deployment-01KD5XH3Q7RZ8M2N4P6T9V1W3Y',
    `COMMIT=${HEX}${HEX.slice(0, 8)}`,
    `{"AccountTag":"${HEX}","TunnelID":"123e4567-e89b-12d3-a456-426614174000"}`,
    'KEY_CREATED_AT=2030-01-31T16:20:00Z',
    'GITHUB_REPO=someone/their-project-2',
    'PASSWORD_UPDATED=2030-01-30',
    '# password: 2030-01-30',
    'SECRET_APP=acme-shop',
    'SECRET_OWNER=ann-dev',
    'SSH_KEY=id_ed25519',
    'SEED_NODES=/ip4/203.0.113.9/udp/10000/quic-v1/p2p/12D3KooWQYhTNQdmr3ArTeUHRYzFg94BKyTkoWBDWez9kSCVe2Xo',
    '{"token_expires_at": "2030-01-31T18:20:00.000Z"}',
    '# use this key only when the main server does not answer the first call',
    '# secret: shown once',
    'MNEMONIC="test test test test test test test test test test test junk"',
    '-----BEGIN CERTIFICATE-----\nMIIDQTCCAimgAwIBAgITBmyfz5m/jAo54vB4ikPmljZbyjANBgkqhkiG9w0BAQsF\nADA5MQswCQYDVQQGEwJVUzEPMA0GA1UEChMGQW1hem9uMRkwFwYDVQQDExBBbWF6\n-----END CERTIFICATE-----',
    'worker-15',
    'worker-16',
    'the servers: worker-15, worker-17',
    '# TokenShopV2, ITokenShopV2.sol, OAuth2Client and ERC20Token at a60b9c42d1e8f7356a0b1c2d3e4f5a6b7c8d9e0f',
    '# image registry.fly.io/acme-shop:deployment-01KD5XH3Q7RZ8M2N4P6T9V1W3Y',
    `# the account ${reversed(HEX)}, used by the site on worker-15 since 2030-01-31`,
    'RPC_URL=https://rpc.example.com/v1/mainnet',
    'IMAGE=tool-v1.2.3-linux-x86_64.tar.gz',
    'HOST_KEY="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBx7Qm3Wv9Tz5Yb8Nc4Hd6Js2Lp"',
    // the addresses of wallets, and keys that every visitor of a page gets
    'treasury rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
    'TRON=TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
    'BTC=bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
    'COSMOS=cosmos1vladfyqptvkdxjrh3sll2njtzf4n9jktnyqa6u',
    'SOL_WALLET_ADDRESS=7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    `STRIPE_PUBLISHABLE_KEY=pk_live_${T1}`,
    'public key: age1qyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgp',
    '  "/ip4/203.0.113.9/udp/10000/quic-v1",',
  ]
  expect(values(lines.join('\n'))).toEqual([])
})

test('twelve characters in a row of a value never show, in any form', async () => {
  const k = known({ '.env': `TOKEN=${T1}\nMNEMONIC="${SEED}"\nPASSWORD=hunter2-Lx9\nDB_PASS=ab"c/d efgh`, 'k.key': `0x${HEX}`, 'b.key': btoa('ABCDEFGHIJKLMNOPQRSTUV') })
  const a = gone('.env'), b = gone('k.key')
  for (const [shown, want] of [
    [`x ${T1} y`, `x ${a} y`],
    [`starts with ${T1.slice(0, 12)}...`, `starts with ${a}...`],
    [`ends with ${T1.slice(-14)}`, `ends with ${a}`],
    [`${T1.slice(0, 16)}\n${T1.slice(16)}`, `${a}\n${a}`],
    [T1.toUpperCase(), a],
    [reversed(T1), a],
    [HEX.toUpperCase(), b],
    [btoa('ABCDEFGHIJKLMNOPQRSTUV').slice(0, 16), gone('b.key')],
    [`${T1}${HEX}`, `${a}${b}`],
    [hex(T1), a],
    [hex(T1).toUpperCase(), a],
    ['{"p":"ab\\"c/d efgh"}', `{"p":"${a}"}`],
    ['?p=ab%22c%2Fd%20efgh', `?p=${a}`],
    ['hunter2-Lx9', a],
    [SEED, a],
    ['the words cotton rural velvet, then', `the words ${a}, then`],
    [SEED.split(' ').map((w, i) => `${i + 1}. ${w}`).join('\n'), `1. ${a}`],
    ['["ladder","cotton","rural"]', `["${a}"]`],
    ['İ'.repeat(20) + T1.slice(0, 20), 'İ'.repeat(20) + a],
  ] as const)
    expect([shown, blank(shown, k)]).toEqual([shown, want])
  // in base64 some letters beside the value belong to it
  for (const inside of [`admin:${T1}`, `ad:${T1}`, `a:${T1}`, 'x:hunter2-Lx9', reversed(T1)]) expect(blank(`Authorization: Basic ${btoa(inside)}`, k)).toMatch(/^Authorization: Basic .{0,9}\[\.env: not for Claude\].{0,9}$/)
  expect(blank(btoa(`the token of the shop is ${T1} since today`).replace(/(.{20})/g, '$1\n'), k)).toMatch(/^[^[]{30,36}\[\.env: not for Claude\][^[]{8,20}$/)
  stays(k, ['cotton rural', btoa('a trumpet and a gadget'), T1.slice(0, 11), `TOKEN=${T1.slice(0, 11)}...`, `0x${'beef'.repeat(10)}`, 'nothing to see', '', 'İ'.repeat(20) + ' plain'])
})

test('what all keys of a kind have in common stays readable', async () => {
  const k = known({
    'a.env': `ANTHROPIC_API_KEY=sk-ant-api03-${T1}\nJWT_TOKEN=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${T2}\nFLY_API_TOKEN=fm2_lJPECAAAAAAAA${T2}${btoa('x https://api.fly.io/aaa/v1 ')}\nLINE=${T1}AAAAMwAAAAtzc2gtZWQyNTUxOQAAACA${T2}\nSSH_KEY=${btoa(`-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQ\n${T1}\n`)}`,
    'z.key': `0x${'0'.repeat(40)}${HEX.slice(0, 24)}`,
    'y.key': `0x${'ff00'.repeat(8)}${HEX}`,
  })
  stays(k, ['sk-ant-api03-XXXXXXXX', btoa('-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmU'), 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJub3QiOiJzZWNyZXQifQ', 'fm2_lJPECAAAAAAAAsomeOther', btoa('go to https://api.fly.io/'), 'b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZWQyNTUxOQ', '0x' + '0'.repeat(40), `0x${'0'.repeat(25)}${HEX.slice(0, 7)}`, 'ff00'.repeat(6), `sk-ant-api03-${T1.slice(0, 5)}`])
  for (const n of [6, 20]) expect(blank(`sk-ant-api03-${T1.slice(0, n)}`, k)).toMatch(/^sk-ant-(api03-)?\[a\.env: not for Claude\]$/)
})

test('a random key shows nowhere, whatever its beginning looks like', async () => {
  const { word } = dice(5)
  for (const [front, abc, n] of [['sk-ant-api03-', `${BASE62}-_`, 95], ['sk-proj-', `${BASE62}-_`, 60], ['GOCSPX-', `${BASE62}-_`, 28], ['ghp_', BASE62, 36], ['', '0123456789abcdef', 64]] as const) {
    const keys = Array.from({ length: 300 }, () => word(n, abc))
    const k = known({ '.env': keys.map((key, i) => `KEY_${i}=${front}${key}`).join('\n') })
    const show = (key: string) => {
      const left = blank(`${front}${key}`, k)
      return left.replaceAll(gone('.env'), ' ').replace(front, '').split(' ').some(part => part.length > 11)
    }
    expect([front, keys.filter(show), keys.filter(key => show(key.toUpperCase()))]).toEqual([front, [], []])
  }
})

test('a random key does not pass for words', async () => {
  const { word } = dice(11)
  const share = (n: number, abc: string) => Array.from({ length: 5_000 }, () => isWordy(word(n, abc))).filter(Boolean).length
  expect(['TokenShopV2', 'ITokenShopV2Test', 'ERC20Token', 'worker-15.example.com', 'llama-3.3-70b-instruct', 'x86_64-linux', 'q1Zx8Wv3Ub5Tn7Rm9Pk2Lh4Gf6'].map(isWordy)).toEqual([true, true, true, true, true, true, false])
  expect([share(16, BASE62) < 100, share(24, BASE62) < 15, share(32, 'abcdef0123456789') < 3, share(32, BASE62 + '-_') < 5]).toEqual([true, true, true, true])
})

test('a key as a list of numbers does not show', async () => {
  const { next } = dice(3)
  const numbers = Array.from({ length: 64 }, () => next() % 256)
  for (const k of [known({ '.env': `SOLANA_PRIVATE_KEY=[${numbers.join(',')}]` }), known({ '.env': JSON.stringify(numbers) })])
    for (const shown of [numbers.join(','), numbers.join(', '), numbers.join(',\n  '), numbers.slice(20, 40).join(', ')]) expect(blank(`[${shown}]`, k).replace(gone('.env'), '')).toMatch(/^\[?[\d, ]{0,6}\]?$/)
})

test('a password beside its name is found, however it is written', async () => {
  const is = (text: string, password: string) => expect([text, blank(`it is ${password}`, known({ 'notes.md': `# Notes\nuser: ann\n${text}\nend\n` }))]).toEqual([text, `it is ${gone('notes.md')}`])
  for (const line of ['password violeta1974', 'Password is violeta1974', 'the password of the bank is violeta1974', '**Password:** violeta1974', 'password (new): violeta1974', '| password | violeta1974 |', '<password>violeta1974</password>', '<property name="password" value="violeta1974"/>', "define('DB_PASSWORD', 'violeta1974');", "$config['password'] = 'violeta1974';", 'password:\n  violeta1974', 'password: |\n  violeta1974', 'requirepass violeta1974', 'jdbc:mysql://h/x?user=a&password=violeta1974', 'machine h\n  login ann\n  password violeta1974', 'name,url,username,password\nShop,https://shop.example.com,ann,violeta1974', '| user | password |\n| --- | --- |\n| ann | violeta1974 |']) is(line, 'violeta1974')
  is('login ann password mqzvhtkwplxs', 'mqzvhtkwplxs')
  is('SMTP_PASSWORD="abqd wfgh zjkl mxop"', 'abqdwfghzjklmxop')
  is('PIN_CODE=48392017', '48392017')
  // a word in a sentence about passwords is none
  const lines = ['The password is required, and the password is encrypted.', 'the secret of worker-15', 'Rotate the password\n- worker-15\n- worker-16', 'kind: Secret\nmetadata:\n  name: app-tls-2', 'if (password !== undefined && password.length > 12) return', 'function login(user, password, rememberMe2) {}', 'secret: process.env.JWT_SECRET', 'password = crypto.randomBytes(16)', '| password | reason |\n| --- | --- |\n| unknown | forgotten |']
  for (const line of lines) expect([line, values(`# Notes\n${line}\nend of it\n`)]).toEqual([line, []])
})

test('a key of letters or of digits alone does not show, not even in part', async () => {
  const { next, word } = dice(77)
  for (const [n, abc] of [[32, BASE62.slice(26, 52)], [32, BASE62.slice(0, 26)], [24, '0123456789'], [12, BASE62]] as const) {
    const shown = Array.from({ length: 100 }, () => word(n, abc)).filter(key => {
      const at = next() % (n - 11)
      return blank(`x ${key.slice(at, at + 12)} y`, known({ '.env': `A=1\nTOKEN=${key}\nB=2` })) !== `x ${gone('.env')} y`
    })
    expect([n, abc, shown.length < 6 || shown]).toEqual([n, abc, true])
  }
  expect(values('AUTH=OAuth2Client\nKEY=MyAppTokenStore\nTOKEN_EXPIRY=1766500000000')).toEqual([])
})

test('colours, zero bytes and letters that are typed over do not hide a secret', async () => {
  const k = known({ '.env': `TOKEN=${T1}\nMNEMONIC="${SEED}"`, 'notes/plan.md': NOTES, 'notes/offer.txt': OFFER.join('\n') })
  const wide = (s: string) => [...s].map(c => `${c}\0`).join('')
  const red = (s: string, part: RegExp) => s.replace(part, m => `\x1b[01;31m\x1b[K${m}\x1b[m\x1b[K`)
  for (const shown of [red(T1, /bLm|V6/g), wide(T1), wide(T1).slice(0, 40), [...T1].map(c => `${c}\b${c}`).join('')]) expect(blank(`x ${shown} y`, k)).toMatch(/^x (Z\x08)?\[\.env: not for Claude\]\0? y$/)
  expect(blank(btoa(wide(`$t="${T1}"`)), k)).toMatch(/^.{0,14}\[\.env: not for Claude\].{0,9}$/)
  expect(blank(red(SEED, /\w+/g), k)).toContain(gone('.env'))
  expect(blank(red(SEED, /\w+/g), k)).not.toMatch(/cotton|sunset/)
  expect(blank(red(NOTES, /the/g), k)).toBe(`${gone('notes/plan.md')}\n`)
  expect(blank(OFFER.map(l => `\x1b[32m+\x1b[m\x1b[32m${l}\x1b[m`).join('\n'), k)).not.toMatch(OF_OFFER)
  stays(k, [red('the launch of the new page', /the/g), wide('nothing to see here, really nothing'), '\x1b[1mbold\x1b[0m'])
})

test('ordinary words of a .env stay readable in every other text', async () => {
  const k = known({ '.env': ENV })
  stays(k, [
    'development',
    'NODE_ENV=development',
    'PORT=3000',
    'APP_NAME=shop',
    'the shop listens on http://localhost:3000 in development',
    'import wordpress',
    'const x = undefined',
    'select * from customers -- in the database',
    'npm install bcryptjs kubernetes sentencepiecetokenizer',
    'psql -h localhost -U storefront storefront',
    'more information for production, by alexandramontgomery',
  ])
  expect(blank(`API_KEY=${T1}\nADMIN_PASSWORD=Tq7#vLx!9Rm$Zb4&Kd2w`, k)).not.toMatch(/Zk93|vLx!/)
  const words = known({ 'a.env': '# for bob/client\nPASSWORD=X7#acme-shop-Q9\nKEY_PURPOSE=TransactionSigning\nTOKEN=acme-shop-Zk93xQ7bLm2RtY8uPw4N' })
  stays(words, ['the transactions are mined, transactionSignings', 'cd C:/Users/ann/acme/docs', 'repos/client/src', 'fly deploy -a acme-shop --remote-only'])
  expect(blank('acme-shop-Zk93xQ7bLm2R', words)).toContain(gone('a.env'))
})

test('names of code in a note or a source file stay readable in every other text', async () => {
  const k = known({
    'notes/code.md': 'The token goes through SafeERC20, P2PEvent, mapping(bytes32, `src/v2/Bundle.sol`, |6|no|no| and `keccak256(0x02, salt)`.\nSee C:/Users/ann/app, SignatureChecker.isValidERC1271SignatureNow and build-plan-2030-01-31.md.\nSecrets: they are never in the logs, and they live in `C:/Users/ann/keys` on this computer.\n',
    'private/form.ts': `const isKey = (v: string) => /^[0-9a-fA-F]{8}$/.test(v)\nconst name = encodeURIComponent(input.value.trim().toLowerCase())\nconst token = req.headers.authorization?.toLowerCase()\nconst url = URL.createObjectURL(blob)\n`,
  })
  stays(k, ['using SafeERC20 for IERC20;', 'P2PEvent::Connected', 'mapping(bytes32 => address)', 'docs/build-plan-2030-01-31.md', 'src/v2/Other.sol', 'C:/Users/ann/other', '/[0-9a-fA-F]{40}/', 'encodeURIComponent(id)', 'const s = input.value.trim()', 'name.toLowerCase()', 'URL.createObjectURL(file)', 'keccak256(0x01)'])
})

test('settings are not taken for a seed phrase, and headings stay readable in every other text', async () => {
  const k = known({ '.env': 'APP_NAME=shop\nAPP_ENV=local\nLOG_LEVEL=debug\nCACHE_STORE=file\n', 'notes/plan.md': '# Notes\n\n## Installation\n## Usage\n## Configuration\n## License\n' })
  stays(k, ['LOG_LEVEL=debug npm start', "'name' => env('APP_NAME', 'shop'),", '# Shop\n\n## Installation\n\nRun npm install.\n\n## Usage\n\nOpen it.\n\n## Configuration\n\nSee .env.\n\n## License\n\nMIT'])
})

test('a short password that stands in base64 is known in its plain form too', async () => {
  const files = {
    'secret.yaml': 'apiVersion: v1\nkind: Secret\ndata:\n  password: aHVudGVyMi1MeDk=\n',
    '.npmrc': '//registry.example.com/:_auth=YW5uOmh1bnRlcjItTHg5\n',
    'config.json': '{"auths":{"ghcr.io":{"auth":"YW5uOmh1bnRlcjItTHg5"}}}',
  }
  for (const [name, text] of Object.entries(files)) expect(blank('login failed (tried hunter2-Lx9)', known({ [name]: text }))).toBe(`login failed (tried ${gone(name)})`)
})

test('the project of a service account stays readable, its key does not', async () => {
  const account = JSON.stringify({ type: 'service_account', project_id: 'shop-prod-123456', private_key_id: HEX, private_key: `-----BEGIN PRIVATE KEY-----\n${T1}${T2}\n-----END PRIVATE KEY-----\n`, client_email: 'web-app@shop-prod-123456.iam.gserviceaccount.com', client_x509_cert_url: 'https://www.googleapis.com/robot/v1/metadata/x509/web-app%40shop-prod-123456.iam.gserviceaccount.com' }, null, 2)
  const k = known({ 'secrets/sa.json': account })
  stays(k, ['"project_id": "shop-prod-123456"', 'gcloud config set project shop-prod-123456', 'web-app@shop-prod-123456.iam.gserviceaccount.com'])
  expect(blank(`${T1}${T2}`, k)).toBe(gone('secrets/sa.json'))
})

// Those of other kinds are in keys.node.test.mjs.
test('the public half of an OpenSSH key stays readable, though the private file holds it too', async () => {
  const { next } = dice(9)
  const random = (n: number) => Array.from({ length: n }, () => String.fromCharCode(next() % 256)).join('')
  const long = (n: number) => String.fromCharCode(0, 0, n >> 8, n & 255)
  const field = (s: string) => long(s.length) + s
  const openssh = (blob: string, secret: string) => `-----BEGIN OPENSSH PRIVATE KEY-----\n${btoa(`openssh-key-v1\0${field('none')}${field('none')}${field('')}${long(1)}${field(blob)}${field(secret)}`).replace(/.{70}/g, '$&\n')}\n-----END OPENSSH PRIVATE KEY-----\n`

  const modulus = `\0\xb1${random(255)}`, exponent = '\x01\0\x01', rest = random(500)
  const rsa = field('ssh-rsa') + field(exponent) + field(modulus)
  const point = `\x04${random(64)}`, ecdsa = field('ecdsa-sha2-nistp256') + field('nistp256') + field(point)
  const files: [string, string, string][] = [
    ['ssh-rsa', rsa, openssh(rsa, `${random(8)}${field('ssh-rsa')}${field(modulus)}${field(exponent)}${field(rest)}`)],
    ['ecdsa-sha2-nistp256', ecdsa, openssh(ecdsa, `${random(8)}${ecdsa}${field(rest.slice(0, 32))}`)],
  ]
  for (const [kind, blob, file] of files) {
    const line = `${kind} ${btoa(blob)} ann@pc`
    for (const k of [known({ 'keys/id': file }), known({ 'keys/id': file, 'keys/id.pub': line })]) {
      stays(k, [line])
      expect(blank(file, k)).toBe(gone('keys/id') + (file.endsWith('\n') ? '\n' : ''))
      const inner = file.split('\n').slice(-4)[0]!
      if (kind === 'ssh-rsa') expect(blank(inner, k)).toBe(gone('keys/id'))
    }
  }
})

test('a name in the placeholder is not searched again', async () => {
  const k = known({ 'keys/keycloak-realm7.env': 'KC_DB_PASSWORD=keycloak-realm7\nKC_SECRET=storefront-realm-2026' })
  expect(blank('storefront-realm-2026 and keycloak-realm7', k)).toBe(`${gone('keys/keycloak-realm7.env')} and ${gone('keys/keycloak-realm7.env')}`)
})

test('a file with very many values does not open the others', async () => {
  const { word } = dice(21)
  const k = known({ 'list.txt': Array.from({ length: 3_000 }, () => word(24)).join('\n'), '.env': `TOKEN=${T1}` })
  for (const form of [T1, btoa(T1), reversed(T1), hex(T1), T1.slice(5, 20)]) expect(blank(form, k)).toMatch(/^.{0,4}\[\.env: not for Claude\].{0,4}$/)
  const odd = known({ x: 'x'.repeat(300_000) + '1Y', y: '\uD83D broken letter 1Y', z: `correct (horse battery ${SEED} [staple`, q: '+*?$^', '.env': `TOKEN=${T1}` })
  expect(blank(`x ${T1.slice(0, 20)} y`, odd)).toBe(`x ${gone('.env')} y`)
})

// --------------------------------------------------------------- the text

test('forty characters of a file do not show, whatever printed them', async () => {
  const name = 'notes/plan.md'
  const k = known({ [name]: NOTES })
  const sentence = 'The launch is moved to the second week of May, because the supplier in Porto\ndelivers the bottles later.'
  const hidden = (text: string) => expect([text.slice(0, 60), /launch is moved|Porto|bottles|Oliveira|pallets|labels|Lisbon/i.test(blank(text, k))]).toEqual([text.slice(0, 60), false])
  expect(blank(NOTES, k)).toBe(`${gone(name)}\n`)
  expect(blank(`He writes: ${sentence} That is all.`, k)).toBe(`He writes: ${gone(name)} That is all.`)
  hidden(NOTES.toUpperCase())
  hidden(sentence.replace(/\s/g, '\n')) // one word to a line
  hidden(JSON.stringify({ content: NOTES })) // with \n for each line
  hidden(JSON.stringify(JSON.stringify({ content: NOTES })))
  hidden(NOTES.replace(/\n/g, '\r\n'))
  hidden(NOTES.replace(/ {2,}/g, ' ').replace(/-{4,}/g, '---')) // the table by another program
  hidden(NOTES.split('\n').map((l, i) => `${String(i + 1).padStart(6)}\t${l}`).join('\n')) // cat -n
  hidden(NOTES.split('\n').map((l, i) => `${i + 1}\u2192${l}`).join('\n'))
  hidden(NOTES.split('\n').map((l, i) => `notes/plan.md:${i + 1}:${l}`).join('\n')) // grep -rn ''
  hidden(NOTES.split('\n').map((l, i) => `C:/Users/ann/app/notes/plan.md:${i + 1}:${l}`).join('\n'))
  hidden(`diff --git a/notes/plan.md b/notes/plan.md\n@@ -0,0 +1,20 @@\n${NOTES.replace(/^/gm, '+')}`)
  hidden(NOTES.replace(/^/gm, '> '))
  for (const form of [btoa(NOTES), btoa(`x${NOTES}`).replace(/.{76}/g, '$&\n'), hex(NOTES)]) expect(blank(form, k).replaceAll(gone(name), '').length).toBeLessThan(40)
  // what others have written about the same things
  stays(k, ['The launch is moved', 'the supplier in Porto delivers', '| Customer        | Discount |', 'See https://github.com/ann/shop and docs/architecture/overview-of-the-services.md'])
})

test('short lines of a file do not show, whatever stands before or behind them', async () => {
  const k = known({ 'notes/offer.txt': OFFER.join('\n'), '.env': `MNEMONIC="${SEED}"` })
  const fronts: ((line: string, i: number) => string)[] = [
    (l, i) => `a1b2c3d4 (Ann Example 2030-01-31 10:00:00 +0100 ${i}) ${l}`,
    l => `web-1  | ${l}`,
    l => `2030-01-31T10:00:00.123Z ${l}`,
    (l, i) => `my notes/offer.txt:${i}:${l}`,
    (l, i) => `C:\\Users\\Ann Example\\app\\notes\\offer.txt:${i}:${l}`,
    (l, i) => `notes/offer.txt-${i}-${l}`,
    l => `++${l}`,
    (l, i) => `[${i}] ${l}`,
    l => `<li>${l}</li>`,
    (l, i) => JSON.stringify({ n: i, text: l }),
  ]
  for (const front of fronts) {
    const out = blank(OFFER.map(front).join('\n'), k)
    expect([out, OF_OFFER.test(out)]).toEqual([out, false])
    expect(out.split(gone('notes/offer.txt')).length).toBeGreaterThan(1)
    expect(blank(SEED.split(' ').map(front).join('\n'), k)).not.toMatch(/cotton|velvet|sunset/)
  }
  // what stands between them stays
  expect(blank(`1 ${OFFER[0]} (a)\n2 ${OFFER[1]} (b)\n3 ${OFFER[2]} (c)`, k)).toBe(`1 ${gone('notes/offer.txt')} (a)\n2 ${gone('notes/offer.txt')} (b)\n3 ${gone('notes/offer.txt')} (c)`)
  stays(k, [`1: ${OFFER[1]}\n2: ${OFFER[2]}`, [...OFFER].reverse().join('\n'), 'the cotton is rural, the velvet is not'])
})

test('a table does not show when a program prints it in another shape', async () => {
  const head = ['customerName', 'emailAddress', 'phoneNumber', 'homeTown']
  const people = [
    ['Ines Duarte', 'ines.duarte@miramar.example.com', '+351 912 345 678', 'Porto'],
    ['Marta Reis', 'marta.reis@padaria.example.com', '+351 966 104 553', 'Braga'],
    ['Tiago Melo', 'tmelo@shipping.example.com', '+351 934 210 668', 'Faro'],
    ['Clara Nunes', 'clara@notary.example.com', '+351 962 555 071', 'Evora'],
  ]
  const objects = people.map(p => Object.fromEntries(p.map((v, i) => [head[i], v])))
  const sorted = objects.map(o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? 1 : -1))))
  const files = {
    'people.csv': [head, ...people].map(row => row.join(',')).join('\n'),
    'people.json': JSON.stringify(objects),
    'people.yaml': objects.map(o => Object.entries(o).map(([k, v], i) => `${i ? '  ' : '- '}${k}: ${v}`).join('\n')).join('\n'),
  }
  const shapes = [
    JSON.stringify(objects, null, 2),
    objects.map(o => JSON.stringify(o)).join('\n'),
    JSON.stringify(sorted, null, 1),
    people.map(p => p.map(c => c.padEnd(34)).join('')).join('\n'),
    people.map(p => p.join('\t')).join('\n'),
    people.map(p => `INSERT INTO people VALUES (${p.map(c => `'${c}'`).join(', ')});`).join('\n'),
    people.map(p => `${p[0]} <${p[1]}>`).join('\n'),
    people.map(p => p[1]).join('\n'),
    people.map(p => `| ${p[2]} | ${p[0]} |`).join('\n'),
  ]
  for (const [name, text] of Object.entries(files)) {
    const k = known({ [name]: text })
    for (const shape of shapes) expect([name, shape, /Ines|Marta|Tiago|Clara|example\.com|\+351/.test(blank(shape, k))]).toEqual([name, shape, false])
    // The code has the names of the fields too.
    stays(k, [`type Customer = {\n${head.map(h => `  ${h}: string`).join('\n')}\n}`, JSON.stringify(head), `${people[0]![0]}, Porto`])
  }
})

test('a list and the fields of a result are searched as one text', async () => {
  const k = known({ 'notes/offer.txt': OFFER.join('\n'), '.env': `TOKEN=${T1}\nDB_PASSWORD=48392017` })
  const patch = { structuredPatch: [{ oldStart: 1, lines: OFFER.map(l => `+${l}`), newStart: 2 }], more: ['a', 7] }
  for (const v of [OFFER, OFFER.map((text, n) => ({ n, text })), patch]) expect(JSON.stringify(blank(v, k))).not.toMatch(OF_OFFER)
  const out = blank(patch, k)
  expect([out.structuredPatch[0]!.oldStart, out.structuredPatch[0]!.lines.length, out.structuredPatch[0]!.newStart, out.more]).toEqual([1, 6, 2, ['a', 7]])
  expect(out.more).toBe(patch.more)
  expect(blank({ env: { [`Bearer ${T1}`]: { ok: true } }, n: 48392017, m: 48392018 }, k)).toEqual({ env: { [`Bearer ${gone('.env')}`]: { ok: true } }, n: gone('.env'), m: 48392018 })
})

test('a dump and an encoded form do not show what they hold', async () => {
  const name = 'notes/plan.md'
  const plan = 'The launch is moved to the second week of May, because the supplier in Porto delivers the bottles later.'
  const k = known({ [name]: plan, '.env': `TOKEN=${T1}`, 'ru.txt': 'Запуск перенесён на вторую неделю мая, потому что поставщик задерживает бутылки.' })
  const rows = (s: string, n: number, row: (part: string, at: number) => string) => s.match(new RegExp(`.{1,${n}}`, 'g'))!.map((part, i) => row(part, i * n)).join('\n')
  const at = (n: number, base = 16, width = 8) => n.toString(base).padStart(width, '0')
  const xxd = (n: number) => (s: string) => rows(s, n, (part, i) => `${at(i)}: ${hex(part).replace(/.{4}/g, '$& ').trim().padEnd(n * 2.5)} ${part}`)
  const forms: Record<string, (s: string) => string> = {
    xxd: xxd(16),
    'xxd -c 8': xxd(8),
    'hexdump -C': s => rows(s, 16, (part, i) => `${at(i)}  ${hex(part).replace(/../g, '$& ').trim().padEnd(48)} |${part}|`),
    hexdump: s => rows(s, 16, (part, i) => `${at(i, 16, 7)} ${hex(part).replace(/(..)(..)/g, '$2$1 ').trim()}`),
    'od -tx1': s => rows(s, 16, (part, i) => `${at(i, 8, 7)} ${hex(part).replace(/../g, '$& ').trim()}`),
    'od -c': s => rows(s, 16, (part, i) => `${at(i, 8, 7)}${[...part].map(c => `   ${c}`).join('')}`),
    'a Buffer': s => `<Buffer ${hex(s).replace(/../g, '$& ').trim()}>`,
    'a Buffer in JSON': s => JSON.stringify({ type: 'Buffer', data: [...s].map(c => c.charCodeAt(0)) }),
    'percent signs': encodeURIComponent,
    'a form': s => `body=${s.replace(/ /g, '+')}`,
    'base64 twice': s => btoa(btoa(s)),
    escapes: s => [...s].map(c => `\\u${at(c.charCodeAt(0), 16, 4)}`).join(''),
  }
  for (const [form, print] of Object.entries(forms)) for (const [file, secret] of [[name, plan], ['.env', `x ${T1} y`]] as const) {
    const out = blank(print(secret), k)
    expect([form, out, out.replaceAll(gone(file), '').length < 30, out.includes(gone(file))]).toEqual([form, out, true, true])
  }
  expect(blank({ data: [...plan].map(c => c.charCodeAt(0)) }, k).data.filter(n => typeof n === 'number')).toEqual([])
  const russian = 'вторую неделю мая, потому что поставщик задерживает'
  const bytes = String.fromCharCode(...new TextEncoder().encode(russian))
  for (const shown of [btoa(bytes), hex(bytes), encodeURIComponent(russian), [...russian].map(c => `\\u${at(c.charCodeAt(0), 16, 4)}`).join('')]) expect(blank(shown, k).replace(gone('ru.txt'), '').length).toBeLessThan(6)
  stays(k, [xxd(16)('Nothing that is secret stands in this file, not a word.'), 'a%20b%20c', '1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15'])
})

test('a piece of forty characters is found wherever it begins', async () => {
  const { word } = dice(31)
  const prose = Array.from({ length: 400 }, (_, i) => word(3 + (i % 7), 'abcdefghijklmnoprstuvw')).join(' ')
  const k = known({ 'a.txt': prose })
  for (let at = 0; at + 42 < prose.length; at += 7) {
    const piece = prose.slice(at, at + 42)
    const left = blank(`<${piece}>`, k)
    expect([at, left.replace(gone('a.txt'), '').trim().length < 6]).toEqual([at, true])
  }
})

test('a text in any language is found', async () => {
  for (const text of ['Запуск перенесён на вторую неделю мая, потому что поставщик задерживает бутылки.', '发布推迟到五月的第二周，因为波尔图的供应商会晚些时候交付瓶子。在四月之前，团队以外的任何人都不会知道这件事，请务必保密。', 'Die Eröffnung verschiebt sich auf Mai, weil die Flaschen später geliefert werden.']) expect(blank(`> ${text} <`, known({ 'plan.txt': text }))).toBe(`> ${gone('plan.txt')} <`)
})

test('a text does not show either when its letters come in the wrong encoding', async () => {
  const text = 'It\u2019s Ann\u2019s plan: we don\u2019t tell \u201cMiramar\u201d \u2013 they\u2019d ask for more. A abertura \u00e9 em mar\u00e7o, o senhorio n\u00e3o aceita outra data.'
  const k = known({ 'notes/plan.md': text })
  const asWindows: Record<string, string> = { '\u2019': '\u00e2\u20ac\u2122', '\u201c': '\u00e2\u20ac\u0153', '\u201d': '\u00e2\u20ac\ufffd', '\u2013': '\u00e2\u20ac\u201c', '\u00e9': '\u00c3\u00a9', '\u00e7': '\u00c3\u00a7', '\u00e3': '\u00c3\u00a3' }
  for (const by of [(c: string) => c, () => '\ufffd', () => '', (c: string) => asWindows[c]!]) expect(blank(text.replace(/[^\0-\x7f]/g, by), k)).toBe(gone('notes/plan.md'))
  stays(k, ['Caf\u00e9 \u2013 it\u2019s open', '\u2713 12 tests passed \u2026'])
})

test('lists of people and places in a file do not show', async () => {
  const mails = Array.from({ length: 60 }, (_, i) => `person.number${i}@customer-${i % 7}.example.com`).join('\n')
  const pages = Array.from({ length: 60 }, (_, i) => `https://admin.example.com/customers/${i}/contract-terms`).join('\n')
  const table = Array.from({ length: 60 }, (_, i) => `${i},Ann Example ${i},+44 7700 9${String(i * 1601).padStart(5, '0')},open`).join('\n')
  for (const text of [mails, pages, table]) expect(blank(text, known({ 'customers.csv': text }))).toBe(gone('customers.csv'))
  stays(known({ 'pages.txt': pages }), ['GET https://admin.example.com/customers/12/contract-terms 200'])
  // short lists too
  const few = ['ines.duarte', 'rui.costa', 'marta.reis', 'joao.pinto', 'ana.lopes', 'paulo.dias'].map((who, i) => `${who}@${['miramar', 'oliveira', 'bakery', 'harbour', 'gallery', 'winery'][i]}.example.com`)
  for (const shown of [few, few.slice(1, 5)]) expect(blank(shown.join('\n'), known({ 'customers.txt': few.join('\n') }))).toBe(gone('customers.txt'))
  const settings = ['DB_HOST=db-7.internal.example.com', 'DB_NAME=customers_prod', 'DB_USER=shop_admin', 'REDIS_HOST=cache-2.internal.example.com']
  expect(blank(settings.slice(0, 3).join('\n'), known({ '.env': settings.join('\n') }))).toBe(gone('.env'))
})

test('the example beside a secret file stays whole', async () => {
  const example = ['APP_NAME=Laravel', 'APP_ENV=local', 'APP_KEY=', 'APP_DEBUG=true', 'APP_URL=http://localhost', '', 'LOG_CHANNEL=stack', 'LOG_LEVEL=debug', '', 'DB_CONNECTION=mysql', 'DB_HOST=127.0.0.1', 'DB_DATABASE=laravel', 'DB_USERNAME=root', 'DB_PASSWORD=', '', 'MAIL_MAILER=log', 'MAIL_HOST=127.0.0.1', 'MAIL_FROM_ADDRESS="hello@example.com"', 'MAIL_FROM_NAME="${APP_NAME}"'].join('\n')
  const env = example.replace('APP_KEY=', `APP_KEY=base64:${T1}=`).replace('DB_PASSWORD=', 'DB_PASSWORD=Tq7#vLx!9Rm$Zb4&Kd2w')
  const k = learn([{ name: '.env', text: env }, { name: '.env.example', text: example, isPublic: true }])
  stays(k, [example, example.replace(/\n/g, '\r\n'), JSON.stringify({ content: example }), example.split('\n').map((l, i) => `${i + 1}\t${l}`).join('\n'), ...example.split('\n\n')])
  expect(blank(env, k)).not.toMatch(/Zk93|Tq7|Laravel/)
  expect(blank(example, known({ '.env': env }))).toContain(gone('.env'))
})

const LICENCE = `Copyright (c) 2026 Ann Example

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights.`
const IMPORTS = `import { useCallback, useEffect, useMemo, useState } from 'react'
import './styles/components/navigation-and-sidebar.css'
import static org.junit.jupiter.api.Assertions.assertEquals;
import numpy.testing.utils as testing_utils, collections.abc as abc
from django.db.models.functions import Coalesce, Lower, TruncMonth
const { readFile, writeFile, mkdir, rename } = require('node:fs/promises')
#include <boost/asio/ip/tcp_and_other_protocols.hpp>
using System.Collections.Generic.Dictionary.Enumerators;
use std::collections::{HashMap, HashSet, BTreeMap, VecDeque};
package com.example.shop.customers.database.models;`

// Each of them decides whether a value is blanked in every text.
test('names of secrets, and names of settings that hold none', async () => {
  for (const name of 'PASS PASSWORD PASSWORT PASSWD PASSPHRASE PASSCODE PASSWORDS PWD SECRET SECRETS SEED MNEMONIC PHRASE PIN PIN_CODE PW PSK SENHA'.split(' ')) expect([name, values(`DB_${name}=correct-horse9`)]).toEqual([name, ['correct-horse9']])
  // These have other values too, so only one that does not look like words is a secret.
  for (const name of 'KEY KEYS TOKEN AUTH CREDENTIAL CREDENTIALS AUTHORIZATION'.split(' ')) expect([name, values(`DB_${name}=xk7-qw9z2`), values(`DB_${name}=blue-north-9`)]).toEqual([name, ['xk7-qw9z2'], []])
  expect(values('DB_COLOUR=xk7-qw9z2')).toEqual([])
  for (const name of 'ACCOUNT_ID ZONE_ID PROJECT_ID CHAIN_ID CLIENT_ID KEY_ID TUNNEL_ID ACCOUNT_TAG ADDRESS ADDR PUBLIC_KEY PUBKEY HOST_KEY PORT HOST USER USERNAME EMAIL REGION BOOTSTRAP_ARGS TYPE NAME ALGORITHM ALG CURVE METHOD PROVIDER STANDARD MODEL IMAGE COMMIT VERSION BRANCH REPO REPOSITORY ORG APP FOR OWNER STORE SCOPE DRIVER HASHER BACKEND MANAGER PATH ROUTE DATA ENV LEVEL LAYOUT CREATED UPDATED ROTATED EXPIRES CREATED_AT UPDATED_ON'.split(' ')) expect([name, values(`APP_SECRET_${name}=blue-north-9`)]).toEqual([name, []])
  for (const word of 'password passwort passwd passphrase passcode requirepass pwd psk senha secret securestring'.split(' ')) expect([word, values(`# ${word} "Tq7vLx9Rm" for all`)]).toEqual([word, ['Tq7vLx9Rm']])
  // The number of an account, a commit, a request or a deployment, in a sentence.
  for (const id of [HEX, HEX + HEX.slice(0, 8), UUID, 'deployment-01HV8Z3K5M7N9P2Q4R6S8T0VWX']) expect([id, values(`the change ${id} is on the server`)]).toEqual([id, []])
})

test('what stands in many files makes no holes', async () => {
  const table = '| --- | --- | --- | --- | --- | --- | --- | --- | --- |'
  const schema = '{ "type": "string" }, "name": { "type": "string" }, "id": { "type": "string" } }'
  const k = known({ 'private/a.ts': `// ${LICENCE.replace(/\n/g, '\n// ')}\n\n${IMPORTS}\n\n// ${'-'.repeat(70)}\n${schema}\n${table}\n${'='.repeat(80)}\nexport const discount = customer => (customer.pallets > 4 ? 0.22 : 0)\n` })
  stays(k, [LICENCE, IMPORTS, schema, table, '-'.repeat(200), '='.repeat(100), `{ "properties": ${schema} }`, '}\n    }\n  }\n}\n\n    }\n  }\n}\n    }\n  }\n}\n'])
  expect(blank('const discount = customer => (customer.pallets > 4 ? 0.22 : 0)', k)).toContain(gone('private/a.ts'))
})

test('ordinary output of a developer stays as it is', async () => {
  const { next, word } = dice(41)
  const sha = () => word(40, '0123456789abcdef')
  const names = ['react', 'express', '@types/node', 'typescript', 'eslint-plugin-import', 'bcryptjs', 'wordpress-api', '@babel/plugin-transform-runtime']
  const lock = JSON.stringify({ name: 'shop', lockfileVersion: 3, packages: Object.fromEntries(Array.from({ length: 1_100 }, (_, i) => [`node_modules/${names[i % 8]}-${i}`, { version: `${i % 9}.${i % 23}.${i % 7}`, resolved: `https://registry.npmjs.org/${names[i % 8]}/-/${i}-${i % 9}.${i % 23}.tgz`, integrity: `sha512-${word(86)}==`, dev: true, engines: { node: '>=18' } }])) }, null, 2)
  expect(lock.length).toBeGreaterThan(300_000)
  stays(known({ '.env': ENV, 'notes/plan.md': NOTES, 'notes/old.md': `# Old\n\nWe have used wordpress before, on http://localhost:3000, and it was too slow for the shop.\n\n\`\`\`\nnpm install\nnpm run build\n\`\`\`\n\n${LICENCE}\n` }), [
    lock,
    Array.from({ length: 40 }, (_, i) => `commit ${sha()}\nAuthor: Ann Example <ann@example.com>\nDate:   Tue Dec ${1 + (i % 28)} 10:${10 + (next() % 50)}:07 2026 +0100\n\n    Move the launch page to the second menu (#${i})\n`).join('\n'),
    JSON.stringify({ name: 'shop', version: '1.0.0', private: true, license: 'MIT', scripts: { dev: 'NODE_ENV=development next dev -p 3000', build: 'next build', test: 'vitest run' }, dependencies: { bcryptjs: '^2.4.3', next: '^15.0.0' }, repository: 'https://github.com/ann/shop' }, null, 2),
    `TypeError: Cannot read properties of undefined (reading 'customers')\n    at Object.<anonymous> (C:/Users/ann/shop/src/database/customers.ts:17:23)\n    at Module._compile (node:internal/modules/cjs/loader:1554:14)\n    at async Promise.all (index 0)`,
    `# Shop\n\nThe shop listens on http://localhost:3000.\n\n\`\`\`sh\nnpm install\nnpm run build\n\`\`\`\n\nCopy \`.env.example\` to \`.env\` and set \`DB_PASSWORD\` and \`API_KEY\`.\n\nSee docs/architecture/overview-of-the-services.md.\n\n## License\n\n${LICENCE}\n`,
    'On branch main\nYour branch is up to date with \'origin/main\'.\n\nnothing to commit, working tree clean',
    'NODE_ENV=production PORT=8080 APP_NAME=shop npm start',
    `total 16\n-rw-r--r-- 1 ann ann 1204 Dec 23 10:00 .env\ndrwxr-xr-x 2 ann ann 4096 Dec 23 10:00 notes`,
  ])
})

test('other lines of the same log stay readable', async () => {
  const log = (day: string, what: string) => Array.from({ length: 5_000 }, (_, i) => `2030-01-${day} 10:${10 + (i % 50)}:07.${i % 997} INFO  server: request ${what} in ${i % 89} ms for client ${(i * 7919) % 10007}`).join('\n')
  const k = known({ 'logs/a.log': log('01', 'handled') })
  stays(k, [log('02', 'served')])
  expect(blank(log('01', 'handled'), k)).toBe(gone('logs/a.log'))
})

// -------------------------------------------------------------- kinds of file

test('a file that is no text: a small one is covered, a large one and a picture are not', async () => {
  const { next } = dice(51)
  const bytes = (n: number) => String.fromCharCode(0, 1) + Array.from({ length: n }, () => String.fromCharCode(next() % 256)).join('')
  const file = (name: string, b: string) => ({ name, text: b.replace(/[\x80-\xff]/g, '\uFFFD'), base64: btoa(b) })
  const key = bytes(600), large = bytes(20_000)
  const k = learn([file('keys/store.p12', key), file('data/large.bin', large), file('logo.png', bytes(600))])
  for (const form of [btoa(key), hex(key)]) expect(blank(form, k).replaceAll(gone('keys/store.p12'), '').length).toBeLessThan(40)
  stays(k, [btoa(large)])
  expect(isEmpty(learn([file('data/large.bin', large), file('logo.png', key)]))).toBe(true)
})

test('a file in UTF-16 or with a mark in front is read as text', async () => {
  for (const text of [`\uFEFFTOKEN=${T1}`, [...`TOKEN=${T1}`].map(c => `${c}\0`).join(''), `\uFFFD\uFFFD${[...`TOKEN=${T1}`].map(c => `${c}\0`).join('')}`]) expect(blank(`x ${T1}`, known({ 'a.env': text }))).toBe(`x ${gone('a.env')}`)
  // one letter that is no UTF-8 does not make a file unreadable
  expect(blank(`x ${T1}`, known({ 'a.env': `# caf\uFFFD\nTOKEN=${T1}` }))).toBe(`x ${gone('a.env')}`)
})

test('signs of HTML are read in small and in capital letters', async () => {
  const k = known({ '.env': 'PASSWORD=mqz&vh<tkw"plx' })
  for (const shown of ['mqz&amp;vh&lt;tkw&quot;plx', 'mqz&AMP;vh&LT;tkw&QUOT;plx']) expect(blank(`<b>${shown}</b>`, k)).toBe(`<b>${gone('.env')}</b>`)
  stays(k, ['TOM &AMP; JERRY &GT; &Gt;'])
})

test('nothing to hide: every text and value comes back as it is', async () => {
  for (const k of [learn([]), known({ '.env': '', 'a.txt': '\n' })]) {
    expect(isEmpty(k)).toBe(true)
    const v = { a: ['x', T1] }
    expect(blank(v, k)).toBe(v)
    expect(blank(T1, k)).toBe(T1)
  }
  expect(isEmpty(known({ '.env': `A=${T1}` }))).toBe(false)
})

test('every string of a result is searched, and its form stays', async () => {
  const k = known({ '.env': `A=${T1}` })
  const same = { ok: true, n: 3, none: null, gone: undefined, list: ['a', 1, false] }
  expect(blank(same, k)).toBe(same)
  const image = { type: 'image', source: { data: `iVBORw0KGgo${dice(61).word(1_000_001)}` } }
  const at = performance.now()
  expect(blank(image, k)).toBe(image)
  expect(performance.now() - at).toBeLessThan(100)
  const out = blank({ content: [{ type: 'text', text: `it is ${T1}` }, image], stdout: T1, more: same }, k)
  expect(out).toEqual({ content: [{ type: 'text', text: `it is ${gone('.env')}` }, image], stdout: gone('.env'), more: same })
  expect(out.content[1]).toBe(image)
  expect(blank(T1, k)).toBe(gone('.env'))
})

// ------------------------------------------------------------------- the time

// The four below take some tenths of a second. A search that began again at each sign
// would take longer than the five seconds that the test kit gives a test.
test('no file and no text makes it hang', async () => {
  const long = (piece: string, n = 20_000) => piece.repeat(Math.ceil(n / piece.length))
  const odd: Record<string, string> = { letters: `PASSWORD=${long('a')}!`, capitals: `PASSWORD=${long('Ab')}!`, words: long('word '), 'words in lines': long('word\n'), hyphens: `KEY=${long('a-')}!`, dots: `KEY=${long('a.')}!`, slashes: `KEY=/${long('a/')}!`, quotes: `KEY="${long('\\"')}`, json: long('{"a":"b1c2d3e4"},'), equals: long('a=b '), base64: `KEY=${long('QUJD')}`, hashes: long('# x: y '), blanks: `a${long(' ')}b`, 'blanks and a comment': `A=1${long(' ')}#b`, tabs: `a${long('\t')}b`, commas: `a${long(',')}b`, 'many dots': `a${long('.')}b`, brackets: `A=1${long('}')}b`, 'dots and blanks': `a${long('. ')}b`, 'line ends': long('\r\n'), numbers: `[${long('1,')}`, colons: long('a:'), backslashes: long('\\'), quotation: long('"'), emoji: long('\u{1F600}'), 'passwords in a line': long('PASSWORD=mqzvhtkwplx1 '), 'rows with a password': long('name,password,mqzvhtkwplx1\n'), schema: long('"name": { "type": "string" }, "value": { "type": "string" }, ') }
  for (const text of Object.values(odd)) blank(long(text, 60_000), known({ 'a.env': text }))
})

const lines = (n: number, line: (i: number) => string) => {
  const all: string[] = []
  for (let i = 0, length = 0; length < n; length += all[i++]!.length + 1) all.push(line(i))
  return all.join('\n')
}

test('other rows of the same export are searched in time', async () => {
  const row = (i: number) => `${i},open,Porto,2030-01-31,delivered to the supplier`
  blank(lines(200_000, i => row(i + 5_000_000)), known({ x: lines(60_000, row) }))
})

test('base64 in base64 is searched in time', async () => {
  const { word } = dice(71)
  const twice = (n: number) => btoa(btoa(lines(n * 0.56, i => `line ${i} of the export is ${word(5)}`)))
  blank(twice(200_000), known({ x: twice(60_000) }))
  let inside = `TOKEN=${T1} and more`
  for (let i = 0; i < 14; i++) inside = btoa(inside)
  blank(inside, known({ x: `TOKEN=${inside}` }))
})

test('texts of every kind are searched in time for a hundred values and a long text', async () => {
  const { next, word } = dice(7)
  const vocabulary = Array.from({ length: 5_000 }, () => word(2 + (next() % 9), 'abcdefghijklmnopqrstuvwxyz'))
  const prose = (n: number) => lines(n, () => Array.from({ length: 11 }, () => vocabulary[next() % 5_000]).join(' '))
  const notes = prose(200_000)
  const k = known({ '.env': Array.from({ length: 100 }, (_, i) => `KEY_${i}=${word(64, '0123456789abcdef')}`).join('\n'), 'notes.md': notes })
  blank(prose(200_000), k)
  blank('the quick brown fox reads docs/plan.md:12 again. '.repeat(4_000), k)
  blank(word(200_000, 'abcdef0123456789'), k)
  blank(word(200_000), k)
  blank(notes, k)
  blank(JSON.stringify(Array.from({ length: 1_800 }, (_, i) => ({ id: i, name: vocabulary[i], price: next() % 1_000, tags: ['a', 'b'], isOpen: true, at: '2030-01-31' })), null, 1), k)
})
