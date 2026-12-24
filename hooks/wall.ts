// bend-guard: the wall. What stands in a file that may not be read is taken out
// of everything that Claude gets to see, whatever program printed it.
//
// Four nets lie over the same files:
//   values   keys, tokens, passwords: 12 characters in a row, also backwards
//   text     anything else: 40 characters in a row
//   lines    short lines: three that follow each other, whatever stands between them
//   words    of a seed phrase: three that follow each other
// A text is searched in every form that it has: without colours, and with what it
// holds in base64, in hex or in another such form decoded.

type Entry = { name: string; from: number; to: number; least: number; isWords: boolean; isRandom: boolean } // `isRandom`: of letters, and no words
type Span = { from: number; to: number; name: string; id: number } // `id`: of the entry

// The part of a copied piece that has to go. The piece is `from` to `to` in the source.
type Judge = (net: Net, entry: Entry, from: number, to: number) => { from: number; to: number } | undefined

type Net = {
  size: number // of a block
  least: number // of a piece
  source: string // in lower case; each entry begins with a block
  written: string // the same as it was written
  common: Uint8Array // by place in the source: PLACE, EVERYWHERE or 0
  open: string // what is public: halves of keys, example files, and what all keys of a kind have in common
  entries: Entry[]
  owner: Int32Array // by block: its entry
  after: Int32Array // by block: the next one that reads the same, or -1
  first: Map<string, number>
  judge: Judge
}

export type Known = {
  values: Net
  text: Net
  lines: Net
  ids: Map<string, number> // by line, or by word of a seed phrase
  follows: Map<number, string> // by two ids: the file where they follow each other
}

// ------------------------------------------------------------ a text, prepared

// Another form of a text. `from` and `to`: where a piece of it stood.
type View = { text: string; from: (i: number) => number; to: (i: number) => number }

const nested = (outer: View, inner: View): View => ({ text: inner.text, from: i => outer.from(inner.from(i)), to: i => outer.to(inner.to(i)) })

// `by` gives no more characters than it gets.
function replaced(text: string, pattern: RegExp, by: (match: string) => string): View {
  const start = new Int32Array(text.length), end = new Int32Array(text.length)
  const parts: string[] = []
  let n = 0
  let from = 0
  const copy = (to: number) => {
    parts.push(text.slice(from, to))
    while (from < to) {
      start[n] = from
      end[n++] = ++from
    }
  }
  for (const m of text.matchAll(pattern)) {
    copy(m.index)
    const signs = by(m[0])
    const to = from + m[0].length
    for (let i = 0; i < signs.length; i++) {
      start[n] = from
      end[n++] = to
    }
    parts.push(signs)
    from = to
  }
  copy(text.length)
  return { text: parts.join(''), from: i => start[i]!, to: i => end[i - 1]! }
}

// White space in a row is one blank, also where a JSON string has \n for it. The
// backslashes that escape something are gone.
const flat = (text: string): View => replaced(text, /(?: ?(?:[^\S ]|(?<!\\)\\+[nrt])|  )(?:\s|\\+[nrt])*|\\+/g, m => (/^\\+$/.test(m) ? '' : ' '))

// Gone are colours, a letter that is typed over, the zero bytes of UTF-16 and signs
// that show nothing. Bytes of UTF-8 become the letter that they stand for.
const clean = (text: string): View =>
  replaced(text, /\x1b\[[\d;?]*[A-Za-z]|[^\n]\x08|[\xc2-\xdf][\x80-\xbf]|[\xe0-\xef][\x80-\xbf]{2}|[\xf0-\xf4][\x80-\xbf]{3}|[\0\xad\u200b-\u200d\u2060\ufeff\ufffd]/g, m =>
    m.length > 1 && m[0]! > '\xc1' && m[1]! > '\x7f' ? String.fromCodePoint(Math.min(0x10ffff, [...m.slice(1)].reduce((n, c) => n * 64 + (c.charCodeAt(0) & 63), m.charCodeAt(0) & (127 >> m.length)))) : '')

// A few letters grow in lower case, and then the places would not fit.
function lower(text: string): string {
  const low = text.toLowerCase()
  return low.length === text.length ? low : text.replace(/[A-Z]+/g, c => c.toLowerCase())
}

const SIGNS: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '+': ' ' }
const signOf = (m: string): string => SIGNS[m.toLowerCase()] ?? String.fromCodePoint(/^&#\d/.test(m) ? parseInt(m.slice(2)) : parseInt(/[\da-f]+;?$/i.exec(m)![0], 16))
const ofNumbers = (list: string): string => list.replace(/\d+[,\s]*/g, n => String.fromCharCode(parseInt(n)))

function unhex(s: string): string {
  const digit = (i: number) => (s.charCodeAt(i) & 15) + (s.charCodeAt(i) > 64 ? 9 : 0)
  let out = ''
  for (let i = 0; i + 1 < s.length; i += 2) out += String.fromCharCode(digit(i) * 16 + digit(i + 1))
  return out
}

// JSON, HTML and web addresses write some letters in another way.
function* unescaped(text: string): Generator<View> {
  if (/\\[ux][\da-f]{2}|&(?:#\w+|amp|lt|gt|quot|apos);/i.test(text)) yield replaced(text, /\\+u[\da-f]{4}|\\+x[\da-f]{2}|&#(?:\d{1,6}|x[\da-f]{1,5});|&(?:amp|lt|gt|quot|apos);/gi, signOf)
  if (/%(?:0[ad]|[2-7c-f][\da-f])|(?:\+[a-z.,]{1,15}){6}/i.test(text)) yield replaced(text, /%[\da-f]{2}|\+/gi, signOf)
}

// The lines of `xxd`, `hexdump`, `od` and Format-Hex, and bytes as a list of numbers.
// Such a line or list is found as a whole: a dump shows its bytes twice.
const DUMP = /^[ \t]*[\da-f]{6,16}:?[ \t]+((?:[\da-f]{2,8}(?: {1,2}|-|$))+).*$/gim
const DUMP_OF_LETTERS = /^\d{7}((?: {3}[!-~]| {4}| {2}\\\w| \d{3})+)$/gm // od -c
const NUMBERS = /((?:\b\d{1,3}\b[,\s]+){11,}\d{1,3}\b)/g

function* dumped(text: string, rows: RegExp, read: (bytes: string) => string): Generator<View> {
  const found = [...text.matchAll(rows)].map(m => ({ text: read(m[1]!), from: m.index, to: m.index + m[0].length }))
  const row = found.flatMap((r, n) => new Array<number>(r.text.length).fill(n))
  if (row.length > 0) yield { text: found.map(r => r.text).join(''), from: i => found[row[i]!]!.from, to: i => found[row[i - 1]!]!.to }
}

// What a text holds in another form. A piece in base64 or in hex can begin in the
// middle of a group of four or of two, so each beginning is tried. All pieces are
// decoded in one go, which also joins the lines of a long one.
function* decoded(text: string): Generator<View> {
  yield* dumped(text, NUMBERS, ofNumbers)
  yield* dumped(text, DUMP_OF_LETTERS, letters => letters.replace(/.{4}/g, sign => sign.trim() || ' '))
  // `hexdump` alone shows two bytes the wrong way round.
  for (const order of ['$1$2', '$2$1']) yield* dumped(text, DUMP, hex => unhex(hex.replace(/[ -]/g, '').slice(0, 32).replace(/(..)(..)/g, order)))

  const read = (runs: RegExpExecArray[], start: number, group: number, bytes: number, decode: (s: string) => string): View => {
    const at = new Int32Array(runs.reduce((n, m) => n + m[0].length + group, 0))
    let n = 0
    const pieces = runs.map(m => {
      const rest = (m[0].length - start) % group
      const end = m[0].length - (rest === 1 ? 1 : 0) // two of a group of four hold a byte
      if (end - start < 2) return ''
      for (let i = start; i < end; i++) at[n++] = m.index + i
      for (let i = rest; i > 1 && i < group; i++) at[n++] = m.index + end - 1
      return m[0].slice(start, end) + (rest > 1 ? 'A'.repeat(group - rest) : '')
    })
    return { text: decode(pieces.join('')), from: i => at[Math.floor((i * group) / bytes)]!, to: i => at[Math.ceil((i * group) / bytes) - 1]! + 1 }
  }
  const base64 = [...text.matchAll(/[\w+/-]{8,}/g)].filter(m => /[A-Z]/.test(m[0]) && /[g-z]/i.test(m[0])) // the others are words or hex
  for (let start = 0; start < 4 && base64.length > 0; start++) yield read(base64, start, 4, 3, s => atob(s.replace(/-/g, '+').replace(/_/g, '/')))
  const hex = /[\da-f]{16}|(?:[\da-f]{2,8}[^\da-z]{1,2}(?:0x)?){6}/i.test(text) ? [...text.matchAll(/(?<![g-wyz])[\da-f]{2,}/gi)] : []
  for (let start = 0; start < 2 && hex.length > 0; start++) yield read(hex, start, 2, 1, unhex)
}

// In the wrong encoding these become other signs, so a text is also learned and searched
// without them.
const ACCENTS = /[^\0-\x7f]+/g

// Mostly what is decoded is a picture or a checksum, and no text. It is searched for
// values only.
const TEXT = /(?:[\t\n\r -~\u0100-\uffff]\0?|[\xc2-\xdf][\x80-\xbf]|[\xe0-\xef][\x80-\xbf]{2}|[\xf0-\xf4][\x80-\xbf]{3}){20}/

// Each form of a text, and what is in a form that was decoded, once more.
function* views(text: string, depth = 2): Generator<View & { isText: boolean }> {
  const isText = depth === 2 || TEXT.test(text)
  const plain = clean(text)
  yield { ...plain, isText }
  if (depth === 0 || !isText) return
  if (depth === 2 && /[^\0-\x7f]/.test(text)) yield { ...replaced(text, ACCENTS, () => ''), isText }
  const within = function* (forms: Iterable<View>, depth: number) {
    for (const form of forms) for (const view of views(form.text, depth)) yield { ...nested(nested(plain, form), view), isText: view.isText }
  }
  yield* within(unescaped(plain.text), 0)
  yield* within(decoded(plain.text), depth - 1)
}

// ---------------------------------------------------------------------- a net

type Piece = { name: string; text: string; least?: number; isWords?: boolean; isRandom?: boolean; common?: Uint8Array }

function netOf(pieces: Piece[], size: number, least: number, open: string, worth: (block: string, net: Net, i: number) => boolean, judge: Judge): Net {
  const entries: Entry[] = []
  const padded: string[] = []
  let length = 0
  for (const p of pieces) {
    entries.push({ name: p.name, from: length, to: length + p.text.length, least: p.least ?? least, isWords: p.isWords === true, isRandom: p.isRandom === true })
    const pad = size - (p.text.length % size) // one at least, so that no piece goes on into the next entry
    padded.push(p.text, '\uFFFF'.repeat(pad))
    length += p.text.length + pad
  }
  const written = padded.join('')
  const common = new Uint8Array(length)
  pieces.forEach((p, n) => p.common && common.set(p.common.subarray(0, p.text.length), entries[n]!.from))
  const blocks = Math.ceil(length / size)
  const net: Net = { size, least, source: lower(written), written, common, open, entries, owner: new Int32Array(blocks), after: new Int32Array(blocks), first: new Map(), judge }
  // From the end, so that the first place of a block comes first: in a text that
  // repeats itself the longest piece begins there.
  for (let n = entries.length - 1; n >= 0; n--) {
    const entry = entries[n]!
    for (let i = entry.from + (Math.floor((entry.to - entry.from) / size) - 1) * size; i >= entry.from; i -= size) {
      const block = net.source.slice(i, i + size)
      if (!worth(block, net, i)) continue
      net.owner[i / size] = n
      net.after[i / size] = net.first.get(block) ?? -1
      net.first.set(block, i / size)
    }
  }
  return net
}

// Of a block that stands in the files more often than this, only so many places
// are tried: what a file says so often tells little.
const MANY = 10

// The longest piece that a net waits for.
const LONGEST_LEAST = 40

function find(net: Net, text: string): Span[] {
  const { size, source, after, first } = net
  const spans: Span[] = []
  if (first.size === 0) return spans
  let left = 0 // no block and no piece begins before this place
  let done = 0 // where the last piece that was found ends: a new one goes on behind it
  for (let i = 0; i + size <= text.length; i++) {
    if (i < left) continue
    let block = first.get(text.slice(i, i + size)) ?? -1
    let best: Span | undefined
    let longest = { id: -1, from: 0, to: 0 }
    for (let n = 0; block >= 0 && n < MANY; n++, block = after[block]!) {
      let from = block * size
      let to = from + size
      const on = i - from
      const id = net.owner[block]!
      while (from + on > left && from > 0 && source.charCodeAt(from - 1) === text.charCodeAt(from + on - 1)) from--
      while (to + on < text.length && source.charCodeAt(to) === text.charCodeAt(to + on)) to++
      if ((best || longest.id === id) && to - from <= longest.to - longest.from) continue
      longest = { id, from: from + on, to: to + on }
      const entry = net.entries[id]!
      const part = to + on > done && to - from >= Math.min(entry.least, net.least) ? net.judge(net, entry, from, to) : undefined
      if (part && !(best && best.to - best.from >= part.to - part.from)) best = { name: entry.name, id, from: part.from + on, to: part.to + on }
    }
    if (best) {
      spans.push(best)
      done = best.to
    }
    // The same piece is not compared again at each of its places. Another one that
    // begins in it and goes on behind it is still found.
    left = Math.max(left, best ? best.to - net.least : longest.to - LONGEST_LEAST)
  }
  return spans
}

// --------------------------------------------------------- the values of a file

// A setting with such a name holds a secret, whatever it looks like. The names are
// parts of a longer one: PASSENGER and COMPASS are none.
const SURE_NAME = /(?<!BY|COM|TRES)PASS(WOR[DT]|WD|PHRASE|CODE)?S?(?![A-Z])|(PWD|SECRETS?|SEED|MNEMONIC|PHRASE)(?![A-Z])|(^|_)(PIN(_CODE)?|PW|PSK|SENHA)$/i
// With such a name it does when it does not look like words: KEY_NAME is one too.
const LIKELY_NAME = /((KEY|TOKEN|AUTH|CREDENTIAL)S?|AUTHORIZATION)(?![A-Z])/i
// With `_` before each part, as in `account_ID` for accountID.
const PUBLIC_NAME = /(^|[_-])((ACCOUNT|ZONE|PROJECT|CHAIN|CLIENT|KEY|TUNNEL)_ID|ACCOUNT_TAG|ADDRESS|ADDR|PUBLIC_KEY|PUBKEY|HOST_KEY|PORT|HOST|USER|USERNAME|EMAIL|REGION|BOOTSTRAP_ARGS|TYPE|NAME|ALGORITHM|ALG|CURVE|METHOD|PROVIDER|STANDARD|MODEL|IMAGE|COMMIT|VERSION|BRANCH|REPO|REPOSITORY|ORG|APP|FOR|OWNER|STORE|SCOPE|DRIVER|HASHER|BACKEND|MANAGER|PATH|ROUTE|DATA|ENV|LEVEL|LAYOUT|(CREATED|UPDATED|ROTATED|EXPIRES)(_AT|_ON)?)$/i

// The address of a wallet or a contract, a public key, a checksum.
const PUBLIC_VALUE = /^(sha\d{1,3}[-:].*|pk_(live|test)_.*)$/i
const PUBLIC_VALUE_AS_WRITTEN = /^(age|bc|cosmos)1[0-9a-z]{38,62}$|^(ssh-\w+ )?AAAA[BCEG]/
const isPublic = (v: string): boolean => PUBLIC_VALUE.test(v) || PUBLIC_VALUE_AS_WRITTEN.test(v)
// Such an address on other chains. A random key can look the same, so with the name
// of a key it is one.
const ADDRESS = /^(r[1-9A-HJ-NP-Za-km-z]{24,34}|T[1-9A-HJ-NP-Za-km-z]{33})$/

// Where or when something is, or a word that stands in the place of a password.
const PLAIN = [
  /^[a-z][\w+.-]*:\/\//i, // a web address
  /^(~|\.{1,2}|[A-Za-z]:)[\\/]|^(\/[a-z0-9._-]+){2,}\/?$/, // a path
  /^[a-z0-9._/-]+\.(json|env|txt|pem|key|toml|sh|m?[jt]s|md|ya?ml|conf|db|com|org|net|io|dev|app)$/, // a file, a host
  /^\d+(\.\d+)+(:\d+)?$|^\/(ip[46]|dns[46]?)\//, // an address of the net, of a node
  /^\d{4}-\d\d-\d\d(T[\d:.-]+(Z|\+\d\d:?\d\d)?)?$/, // a date, a time
  /^(0-9|a-z|a-f|[_.-])+$/i, // letters of a search pattern
  /^(process|import\.meta|this|self)\.|^[a-z$][\w$]*(\.[\w$]+)*(\(|\.[a-z]+[A-Z][A-Za-z]+$)|^(Get|Read|New|ConvertTo)-[A-Z][A-Za-z]+$/, // a piece of code
  /^(production|development|environment|x-oauth-basic|(test ){11}junk)$/i,
  /^[a-z_ -]*(password|secret|token|key)$|^(change|replace)[-_ ]?(me|this|it)\b[a-z_ -]*$/i, // `your-secret-key`, `change-me-in-production`
]

// Words and numbers with something between them: a name, a date, a passphrase.
// A word is also `TokenBridgeV2`, `ERC20Token`, `server15` and `70b`. Of random
// keys of 16 letters and digits two in a hundred pass for words, of 24 two in a
// thousand, of 32 two in ten thousand.
export function isWordy(v: string): boolean {
  return v.split(/[-_./:=+ ]+/).every(p => /^(?:[A-Z]*|\d+[a-z]{0,3}|(?:[A-Z]{1,6}\d{0,4}(?=[A-Z][a-z]|$))?(?:[A-Z]?[a-z]+(?:(?:[A-Z]?\d{1,4})?[A-Z][a-z]+)*)?(?:[A-Z]?\d{1,5})?[a-z]{0,4})$/.test(p) && (p.match(/\d+/g) ?? []).length < 3)
}

// `my-project`, `value.toLowerCase`, `encodeURIComponent`, cut anywhere.
const WORDS = /^[a-z]*(?:[-_./\\:()?]+[a-z]*|[A-Z][a-z]{3,}|[A-Z]{2,3}(?![a-z])|[A-Z][a-z]*$)*$/

function looksRandom(v: string): boolean {
  if (isWordy(v) || WORDS.test(v)) return false
  const isMixed = /[a-z]/.test(v) && /[A-Z]/.test(v), hasDigit = /\d/.test(v)
  return v.length >= 16 ? isMixed || (hasDigit && (v.match(/[a-z]/gi) ?? []).length > 2) : isMixed && hasDigit
}

// Letters alone: `wordpress`, `keycloak`, `storefront`. To blank such a password would
// blank the word in every other text. Five consonants in a row stand in hardly any word.
const isShortWord = (v: string): boolean => v.length < 16 && !isMixedUp(v) && /^[a-z]+([-_. ][a-z]+)*$/i.test(v) && !/[b-df-hj-np-tv-xz]{5}/i.test(v)

// Of twelve letters and more: `gGmCvLaDBMwU`, and not `OAuth2Client`.
const isMixedUp = (v: string): boolean => v.length > 11 && /^[a-z\d]+$/i.test(v) && ((v.match(/[A-Z]+[a-z]*|[a-z]+/g) ?? []).filter(part => part.length < 3).length > 1 || /[b-df-hj-np-tv-xz]{5}/i.test(v))

// A password in a sentence, a tag, a table or a call: signs, `is` or a line end
// stand between it and its name.
const NAMED = /(?:(?<!by|com|tres)pass(?:wor[dt]|wd|phrase|code)|requirepass|pwd|psk|senha|secret|securestring)(?![\w-])((?:(?: [a-z]+){0,4} (?:is|was)\b| \([^)\n]{0,80}\))?[ \t"'`*|:=>\])([<,{-]*(?:\r?\n\s*)?(?:(?:value|-string)[ ="']+)?)(?=([^\s"'`|<>,;)]{6,})([^\n]{0,3}))/gi
const COLUMN = /^(password|passwd|pwd|secret|passphrase)$/i

const NAMES_A_KEY = /(KEY|TOKEN|AUTH|CREDENTIAL|PASS|PWD|SECRET)\w*["']?\s*[:=]|(?<![a-z\d])(key|token|password|secret)s?(?![a-z\d])/i
// The number of a commit, an account, a token or an image.
const ID = /\b([0-9a-f]{32}|[0-9a-f]{40}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|(deployment-)?01[0-9a-hjkmnp-tv-z]{24})\b/gi

const PHRASE = /(?<![a-z] ?)(?:[a-z]{3,8} ){11,23}[a-z]{3,8}(?! ?[a-z])/g
// None of these words is in the list that seed phrases are made of.
const PROSE = /\b(the|and|for|from|with|not|was|are|has|its|but|their|which|were)\b/

// A longer line is read in parts: some searches begin again at each of its signs.
const LINE = 8_000

type Values = { values: string[]; phrases: string[] }

// The secret values of one file, whatever its form: settings, one password, a
// private key, JSON, YAML, a text with a key in it.
export function valuesOf(content: string): Values {
  const values = new Set<string>()
  const phrases = new Set<string>()
  const open = new Set<string>()
  const named = new Set<string>()
  const add = (v: string, isSure: boolean, isAll = false, isNear = true) => {
    if (v.length < (isSure && [/[a-z]/, /[A-Z]/, /\d/].every(kind => kind.test(v)) ? 6 : 8) || PLAIN.some(p => p.test(v)) || /^0x[0-9a-f]{40}$/i.test(v) || v.startsWith('b3BlbnNzaC1rZXk')) return // the last begins every OpenSSH key
    if (isSure ? !isAll && isShortWord(v) : isPublic(v) || ADDRESS.test(v) || !looksRandom(v) || (!isNear && v.length < 16 && (v.match(/\d+/g) ?? []).length < 2)) return // `SafeERC20` in a sentence
    if (values.has(v)) return
    values.add(v)
    if (/^[a-z]{4}( [a-z]{4}){3}$/.test(v)) values.add(v.replace(/ /g, '')) // so mail providers show it
    // A key or a password that was put into base64 is a secret in its own form too.
    let inside = ''
    try {
      inside = atob(v.replace(/-/g, '+').replace(/_/g, '/'))
    } catch {}
    if (inside.length < (isSure ? 6 : 12) || !/^[\t\n\r\x20-\x7e]+$/.test(inside)) return
    const more = valuesOf(inside)
    for (const s of more.values) values.add(s)
    for (const s of more.phrases) phrases.add(s)
  }
  const text = content
    .replace(/([ \t,.;}\]-])\1{99,}/g, '$1')
    .replace(PUBLIC_BLOCK, '')
    .replace(/\\r|\\n/g, '\n')
    .replace(/\\\//g, '/')
    .replace(/([,{]\s*)(?="[\w.-]+"\s*:)/g, '$1\n')
  // What stands in the block of a private key is one, however it looks.
  for (const m of text.matchAll(/-----BEGIN [A-Z ]*PRIVATE KEY-----([^-]*)-----END/g)) for (const line of m[1]!.split(/\s+/)) add(line, true, true)
  // The bytes of a key as a list of numbers.
  for (const m of text.matchAll(/\[\s*(\d{1,3}(?:\s*,\s*\d{1,3}){31,})\s*\]/g)) values.add(clean(ofNumbers(m[1]!)).text)
  // A seed phrase stands in one line, or one word to a line, or it is all that
  // the file holds, however it is written down.
  const seed = (words: string) => {
    if (!PROSE.test(words) && new Set(words.split(' ')).size > 5) phrases.add(words)
  }
  for (const m of text.matchAll(PHRASE)) seed(m[0])
  for (const m of text.matchAll(/(?:^[ \t]*(?:\d{1,2}[.):]?[ \t]+)?[a-z]{3,8}[ \t]*(?:\r?\n|$(?![^]))){12,24}/gm)) seed((m[0].match(/[a-z]+/g) ?? []).join(' '))
  const all = text.length < 1_000 && !/[=:][^]*[=:]/.test(text) ? (text.toLowerCase().match(/[a-z]+/g) ?? []).filter(w => w !== 'mnemonic') : [] // several settings are none
  if ([12, 15, 18, 21, 24].includes(all.length) && all.every(w => w.length > 2 && w.length < 9)) seed(all.join(' '))

  for (const m of text.matchAll(NAMED)) {
    const v = m[2]!.replace(/&\w+=.*$|[.:\]}]+$/, '')
    // The next line holds nothing else, `password, name2` is a list, and `$x` or `f(` is code.
    if ((m[1]!.includes('\n') && !/^["'`]?\s*$/.test(m[3]!)) || /^[^"'`]*,\s/.test(m[1]!) || /^[$@%\\./]|\w\(|::/.test(v)) continue
    // With a blank alone between them it is one only when it is no word.
    if (/\S/.test(m[1]!) || (/\d/.test(v) ? !/[-_./:]/.test(v) || !isWordy(v) : /[b-df-hj-np-tv-xz]{5}/i.test(v))) add(v, true)
  }
  let head: string[] = []
  for (const l of text.split('\n')) {
    const cells = l.split(/[,;\t|]/).map(c => c.trim().replace(/^["']|["']$/g, ''))
    if (cells.length !== head.length) head = cells.length > 1 && cells.some(c => COLUMN.test(c)) ? cells : []
    else cells.forEach((c, i) => COLUMN.test(head[i]!) && /\w/.test(c) && add(c, true))
  }

  // One word alone, without the user in front of it: `admin:hunter2`. Of more
  // parts the last: `host:5432:*:app:hunter2`, or an address of the net.
  const word = (s: string) => (/\s|=[^=]/.test(s) ? '' : s.split(':').length > 3 ? s.slice(s.lastIndexOf(':') + 1) : s.replace(/^[A-Za-z_][^:]*:(?!\/\/)/, ''))
  const only = text.length < LINE ? word(text.trim()) : ''
  add(only, !isPublic(only) && !ADDRESS.test(only), true)
  const lines = text.split(/\r?\n/).flatMap(l => (l.length > LINE ? (l.match(new RegExp(`[^]{1,${LINE}}(?![^\\s,;])|[^]{1,${LINE}}`, 'g')) ?? []) : l))
  const isShort = lines.length < 5 && lines.filter(l => word(l.trim())).length < 2 // no list of hosts, say
  for (const l of lines) {
    // Words alone, without a name in front of them.
    if (!/[=:~\d]|[a-z][A-Z]|[A-Z]{2}/.test(l)) continue
    const isComment = /^\s*(#|\/\/(?!\S+\/:_))/.test(l) // not `//registry.npmjs.org/:_authToken=` of an .npmrc
    const isProse = isComment || (l.match(/\S+/g) ?? []).length > 2
    // `Host=a;User=b;Password=c`: each setting of a line counts by itself too.
    for (const part of new Set([l, ...l.split(/[;,{}]\s*|\s+(?=["'$]?[A-Za-z_][\w.-]*["']?\s*[:=]\s*\S)/)])) read(part, isComment, isProse, part === l && /^[^\s`|()[\]{}<>]+$/.test(l), isShort)
  }

  function read(whole: string, isComment: boolean, isProse: boolean, isAlone: boolean, isShort: boolean): void {
    const line = whole
      .replace(/\bsha\d{1,3}[-:][\w+/=]+/g, ' ')
      // Of a web address only the password and the random parts are secret.
      .replace(/\b[a-z][\w+.-]{0,20}:\/\/[^\s"'`,;<>()]+/gi, url => {
        const password = /^[^:]+:\/\/[^\s:@/]*:([^\s@/]+)@/.exec(url)?.[1] ?? ''
        add(password, true)
        try {
          add(decodeURIComponent(password), true)
        } catch {}
        const place = url.replace(/^[^:]+:\/\//, '').replace(/\/(commits?|tree|blob|raw|compare)\/[0-9a-f]{40}/g, '')
        for (const part of place.split(/[./?&=#:@]|%40/)) add(part, false)
        return ' '
      })
      .replace(ID, id => (NAMES_A_KEY.test(whole) || !/\s/.test(whole.trim()) || (id.length === 32 && !isProse) ? id : ' '))
    const setting = /^[\s#{,-]*(?:export\s+|set\s+|\$env:|\$)?["']?([A-Za-z_][\w.-]*)["']?\s*[=:]\s*(\S.*)$/i.exec(line)
    const name = setting && !/^=*$/.test(setting[2]!) ? setting[1]!.replace(/([a-z\d])([A-Z])/g, '$1_$2') : '' // `abc123==` is a token with its padding
    // In a batch file the quotes stand around the whole: `set "NAME=value"`.
    const rest = name ? (/^\s*(?:@?set\s+)?"[A-Za-z_][\w.-]*=/i.test(line) ? setting![2]!.replace(/"\s*$/, '') : setting![2]!) : line.trim()
    const quoted = /^"((?:[^"\\]|\\.)*)"|^'([^']*)'/.exec(rest)
    const bare = quoted ? (quoted[1] ?? quoted[2] ?? '').trim() : rest.replace(/(?<!\s)\s+#.*$/, '').replace(/(?<![,;}\]\s])[,;}\]\s]+$/, '').trim()
    const value = name ? bare : /[,;"]/.test(bare) ? '' : word(bare)
    const stem = name.replace(PUBLIC_NAME, '')
    if (stem !== name && !/[\s,;]/.test(value) && !((SURE_NAME.test(stem) || LIKELY_NAME.test(stem)) && looksRandom(value))) {
      open.add(value)
      if (/(HOST|ADDR|ADDRESS)$/i.test(name)) for (const part of value.split(/[/?&=]/)) add(part, false)
      return
    }
    if (SURE_NAME.test(name)) {
      // Not as a whole: a remark, a sentence, a list, a command (`$password = Read-Host`). What
      // is random in them is found below.
      if (!(isComment && /\s/.test(value)) && (quoted !== null || !(/^[[{]|^[A-Z][A-Za-z]+-[A-Z]\w+(\s|$)/.test(value) || (PROSE.test(value) && value.split(' ').length > 6)))) {
        add(value, true)
        named.add(value)
      }
    } else if ((!name || LIKELY_NAME.test(name)) && !isPublic(value) && !(!name && ADDRESS.test(value))) {
      const isMixed = /[a-z]/i.test(value) && /\d/.test(value)
      const isOnePiece = isMixedUp(value) || (/[a-z]/i.test(value) ? value.length > 15 && !/[-_./: ]/.test(value) && !/^[A-Z]?[a-z]{2,}([A-Z][a-z]{2,})+\d{0,4}$/.test(value) : /^\d{14,}$/.test(value) && !/0{6}/.test(value))
      if (name ? isOnePiece || (isMixed && !isWordy(value)) : isAlone && isMixed && (isShort || !isWordy(value))) add(value, true)
    }
    // A password with symbols has small letters, capitals, digits and signs.
    for (const m of rest.matchAll(/[^\s"'`,;:()<>]{12,}/g)) if ([/[a-z]/, /[A-Z]/, /\d/, /[!#$%^&*?@]/].every(kind => kind.test(m[0])) && !/[\\/]|^\$|\$[{(]/.test(m[0])) add(m[0], true)
    for (const m of rest.matchAll(/[A-Za-z0-9+/_.~=-]{8,}/g)) add(m[0].replace(/^[A-Za-z_][\w.-]*=(?=[^=])/, '').replace(/^[-.=]+|[-.]+$/g, ''), false, false, !isProse)
  }

  return { values: [...values].filter(v => !open.has(v) || named.has(v)), phrases: [...phrases] }
}

// ------------------------------------------------------------------ the values

const PIECE = 12
const PUBLIC_BLOCK = /-----BEGIN ([A-Z ]*(?:CERTIFICATE|PUBLIC KEY))-----[^-]*-----END \1-----/g

// What stands in the keys of a kind, whoever they belong to.
const OPENSSH = 'b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZWQyNTUxOQAAACA'
const HEAD = '-----BEGIN OPENSSH PRIVATE KEY-----'
const OF_A_KIND = [`${HEAD} ${OPENSSH}`, btoa(`${HEAD}\n${OPENSSH}`), 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBK', 'fm2_lJPECAAAAAAAA']

// The file of a private key holds the public half too, and that one is needed on
// servers. In base64 it looks different with the place where it begins: three forms.
function publicHalves(bytes: string): string[] {
  const long = (i: number) => bytes.charCodeAt(i) * 256 + bytes.charCodeAt(i + 1)
  const openssh = /\0\0[^]{2}\0\0\0[\x07-\x2a](?:ssh|ecdsa|sk)-/.exec(bytes)?.index ?? -1
  const rsa = /\x02\x82[^]{2}\0/.exec(bytes)?.index ?? -1
  const halves = [
    openssh < 0 ? '' : bytes.slice(openssh + 4, openssh + 4 + long(openssh + 2)),
    rsa < 0 ? '' : bytes.slice(rsa, rsa + 9 + long(rsa + 2)), // with the exponent behind it
    /\x03\x42\0\x04[^]{64}/.exec(bytes)?.[0] ?? '',
  ].filter(half => half)
  return halves.flatMap(half => [half, ...['', '\0', '\0\0'].map(front => btoa(front + half))])
}

function halvesInBlocks(text: string): string[] {
  return [...text.replace(/\\[rn]/g, '\n').matchAll(/-----BEGIN [A-Z ]*PRIVATE KEY-----([^-]*)-----END/g)].flatMap(m => {
    try {
      return publicHalves(atob(m[1]!))
    } catch {
      return []
    }
  })
}

function piecesOf(name: string, value: string): Piece[] {
  const isWords = isWordy(value) && (value.length < 16 || /[-_./:=+ ]/.test(value) || /^[A-Z]?[a-z]{2,}(?:[A-Z][a-z]{2,})+\d{0,4}$/.test(value))
  // One word of a password made of words stands in other texts too.
  if (isWords || value.length < PIECE) return [{ name, text: value, least: Math.min(value.length, 24), isWords: true }]
  // All keys of a kind begin alike: `sk-ant-`, `fm2_`, the head of a JWT. So a
  // piece counts only with six characters behind that.
  const head = /^(?:eyJ[\w-]+\.|(?:[a-z]{2,12}\d{0,2}[-_])+|[A-Z]{2,8}[-_])/.exec(value)?.[0].length ?? 0
  const own = value.length > head + 6 ? value.slice(Math.max(0, head - 6)) : value
  const isRandom = /^([a-z]+|[A-Z]+)$/.test(value) && /[b-df-hj-np-tv-xz]{4}/i.test(value)
  return [own, [...own].reverse().join('')].map(text => ({ name, text, least: Math.min(text.length, 40), isRandom }))
}

// Twelve characters of a key and not of something that stands in many texts:
// words, a row of zeros, the public half.
function isTelling(net: Net, from: number, isRandom: boolean): boolean {
  const piece = net.written.slice(from, from + PIECE)
  if ((WORDS.test(piece) && !isRandom) || /(.)\1{4}|[a-z] [a-z]/i.test(piece)) return false
  const low = net.source.slice(from, from + PIECE)
  return new Set(low).size > 4 && !net.open.includes(low)
}

const judgeValue: Judge = (net, entry, from, to) => {
  if (!entry.isWords) for (let k = from; k + PIECE <= to; k++) if (isTelling(net, k, entry.isRandom)) return { from: k, to }
  const piece = net.source.slice(from, to)
  return piece.length >= entry.least && new Set(piece).size > 4 && !net.open.includes(piece) ? { from, to } : undefined
}

// -------------------------------------------------------------------- the text

const IMPORT = /^\s*(import (static )?[\w.*]+( as \w+)?(, [\w.]+( as \w+)?)*;?|import ['"][^'"]+['"];?|.* from ['"][^'"]+['"];?|from \S+ import .*|#include .*|(const|let|var) .* = require\([^)]*\);?|using [\w.= ]+;|use [\w:{}, *]+;|package [\w.]+;?)\s*$/
const LICENCE = /^\W*(copyright\b|\(c\)|spdx-license-identifier)|permission is hereby granted, free of charge|the above copyright notice|provided (by the copyright holders|"as is")|licensed under the|a copy of the license|under the terms of the (gnu|mit)|(gnu|mozilla) [a-z ]*public license|redistributions? (and use in source|of source code|in binary form)/im
const COMMENT = /^\s*(\/\/|\/?\*|#|--|;|%|<!--)/

// A path, a web address or a long name stands in other texts too: one alone tells
// little, a list of them does. Of a mail address that is the part behind the @.
// `NAME=...` is none. An import or a licence tells
// nothing, however long it is.
const PLACE = 1
const EVERYWHERE = 2

function commonPlaces(text: string): Uint8Array {
  const common = new Uint8Array(text.length)
  for (const m of text.matchAll(/(?:(?![\s"'`<>(){}|,;@])[!-~]){16,}/g)) if (/\w[^A-Za-z]+\w/.test(m[0]) && !/^[\w.-]+=/.test(m[0])) common.fill(PLACE, m.index, m.index + m[0].length)
  let start = 0 // of a paragraph: lines without an empty one between them, all remarks or none
  let i = 0
  let was = false
  const close = () => {
    if (i - start < 2_000 && LICENCE.test(text.slice(start, i))) common.fill(EVERYWHERE, start, i)
    start = i
  }
  for (const line of text.split('\n')) {
    const is = COMMENT.test(line)
    if (is !== was || !/[\p{L}\d]/u.test(line)) close()
    was = is
    const end = Math.min(text.length, i + line.length + 1)
    if (line.length < 400 && IMPORT.test(line)) common.fill(EVERYWHERE, i, end)
    i = end
  }
  close()
  return common
}

// Whether a piece says something: the different letters and digits of each of its
// different words, added up. A row of dashes has none, a sentence of 40 characters
// has about 28, and `"type": "string" }, "name": { "type": "string" }` has 14.
function says(text: string, common: Uint8Array): boolean {
  const inAll = new Set<string>(), inOwn = new Set<string>()
  const add = (words: Set<string>, word: string): number => (words.has(word) ? 0 : (words.add(word), new Set(word).size))
  let own = 0, all = 0
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const kind = common[m.index]!
    if (kind === EVERYWHERE) continue
    all += add(inAll, m[0])
    if (kind !== PLACE) own += add(inOwn, m[0])
    if (own >= 18 || all >= 60) return true
  }
  return false
}

const judgeText: Judge = (net, entry, from, to) => {
  const piece = net.source.slice(from, to)
  // The file of a key can end with the public half, just as the public file does.
  const isPublic = net.open.includes(piece.replace(/=* ?-----end.*$/, '').trim())
  return to - from >= entry.least && !isPublic && says(piece, net.common.subarray(from, to)) ? { from: from + Number(piece.startsWith(' ')), to: to - Number(piece.endsWith(' ')) } : undefined
}

// ------------------------------------------------------ short lines, seed phrases

const LINE_BLOCK = 8
const pairOf = (a: number, b: number): number => a * 2 ** 26 + b

const judgeLine: Judge = (_, entry, from, to) => (from === entry.from && to === entry.to ? { from, to } : undefined)

// The hits that follow each other as in the file, when `isEnough` says so.
function following(hits: Span[], text: string, follows: Map<number, string>, isEnough: (run: Span[]) => boolean, gap: RegExp): Span[] {
  const found: Span[] = []
  let run: Span[] = []
  for (const hit of [...hits, undefined]) {
    const last = run.at(-1)
    if (last && hit && hit.from < last.to) continue // the same one again
    const name = last && hit && gap.test(text.slice(last.to, hit.from)) ? follows.get(pairOf(last.id, hit.id)) : undefined
    if (name) run[0]!.name = name
    else {
      if (run.length > 2 && isEnough(run))
        for (const { from, to } of run) {
          const before = found.at(-1)
          // One hole, when only numbers and signs stand between.
          if (before && from > run[0]!.from && !/\p{L}/u.test(text.slice(before.to, from))) before.to = to
          else found.push({ from, to, name: run[0]!.name, id: -1 })
        }
      run = []
    }
    if (hit) run.push({ ...hit })
  }
  return found
}

// A program prints a table, JSON or YAML in another shape. So the fields count and not
// the lines, without the names of the fields: the code of the project has them too.
const TABLE = /\.([ct]sv|jsonl?|ya?ml)$/i
const fieldsOf = (name: string, text: string): string[] =>
  /\.[ct]sv$/i.test(name) ? text.split('\n').slice(1).flatMap(l => l.split(/[,;\t|"]+/)) : text.replace(/["']?[\w.-]+["']?\s*:(?=[\s"'[{\d])/g, '\n').split(/[\n,{}[\]"']+/)

// ---------------------------------------------------------------------- the wall

// A key in a file that is no text has at most so many bytes. Of a larger one, and
// of pictures and archives, only the name is protected: a call that names it is
// refused before it starts.
const KEY_FILE = 18_000
const NO_KEY_FILE = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|pdf|zip|gz|7z|exe|dll|class|pyc)$/i

// One file of a no-read rule. `name` is its path as the placeholder shows it,
// relative to the project. `base64` is needed for a file that is no text. A public
// file, as .env.example beside .env, is not hidden, and what it shares with the
// others is not hidden either.
export function learn(files: readonly { name: string; text: string; base64?: string; isPublic?: boolean }[]): Known {
  const open = [...OF_A_KIND]
  const values: Piece[] = []
  const texts: Piece[] = []
  const rows: { name: string; parts: string[]; isTable?: true }[] = [] // short lines, fields, the words of a seed phrase
  for (const { name, text: content, base64, isPublic } of files) {
    const text = clean(content).text
    if (isPublic || /\.pub$/i.test(name)) { // the public half of a key
      open.push(text)
      continue
    }
    // PowerShell saves as UTF-16: each second byte is zero. An old text file has a few
    // signs that are no UTF-8, one that is no text has many.
    if (!/^\uFFFD{0,2}(?:[^\0]\0){8}/.test(content) && (content.includes('\0') || (content.match(/\uFFFD/g) ?? []).length > content.length / 20)) {
      if (base64 && base64.length <= (KEY_FILE / 3) * 4 && !NO_KEY_FILE.test(name)) {
        const bytes = atob(base64)
        values.push({ name, text: flat(clean(bytes).text).text, least: 40 })
        open.push(...publicHalves(bytes))
      }
      continue
    }
    open.push(...(text.match(PUBLIC_BLOCK) ?? []), ...halvesInBlocks(text))
    const found = valuesOf(text)
    for (const v of found.values) values.push(...piecesOf(name, flat(v).text))
    for (const p of found.phrases) rows.push({ name, parts: p.split(' ') })
    const common = commonPlaces(text)
    const line = flat(text)
    const piece: Piece = { name, text: line.text, common: Uint8Array.from({ length: line.text.length }, (_, i) => common[line.from(i)]!) }
    texts.push(piece)
    const bare = text.replace(ACCENTS, '')
    if (bare !== text) texts.push({ name, text: flat(bare).text })
    if (TABLE.test(name)) {
      rows.push({ name, isTable: true, parts: fieldsOf(name, text).map(f => lower(flat(f).text).trim()).filter(f => f.length >= LINE_BLOCK && f.length < 400 && /[\p{L}\d]/u.test(f)) })
      continue
    }
    const parts: string[] = []
    let at = 0
    for (const m of text.matchAll(/[^\n]+/g)) {
      while (line.from(at) < m.index) at++
      const start = at
      while (line.from(at) < m.index + m[0].length) at++ // behind the last one it is no number
      const low = lower(line.text.slice(start, at)).trim()
      if (low.length >= LINE_BLOCK && common[m.index] !== EVERYWHERE && /[\p{L}\d]/u.test(low) && (low.length < 40 || (low.length < 400 && !says(low, piece.common!.subarray(start, at))))) parts.push(low)
    }
    rows.push({ name, parts })
  }
  const publicText = lower(open.map(text => flat(text).text).join('\n'))

  const ids = new Map<string, number>()
  const follows = new Map<number, string>()
  for (const { name, parts, isTable } of rows) {
    let last: number[] = []
    for (const part of parts) {
      if (part.length >= LINE_BLOCK && publicText.includes(part)) continue
      const id = ids.get(part) ?? ids.size
      ids.set(part, id)
      for (const other of last) {
        follows.set(pairOf(other, id), name)
        if (isTable) follows.set(pairOf(id, other), name)
      }
      // A program prints some columns of a table, and in an order of its own.
      last = [...last, id].slice(isTable ? -5 : -1)
    }
  }
  return {
    values: netOf(values, 6, PIECE, publicText, () => true, judgeValue),
    text: netOf(texts, 20, 40, publicText, (block, net, i) => new Set(block).size > 6 && !(net.common[i] === EVERYWHERE && net.common[i + 19] === EVERYWHERE), judgeText),
    lines: netOf([...ids.keys()].map(text => ({ name: '', text })), LINE_BLOCK, LINE_BLOCK, '', () => true, judgeLine),
    ids,
    follows,
  }
}

export function isEmpty({ values, text, lines }: Known): boolean {
  return [values, text, lines].every(net => net.first.size === 0)
}

function spansOf(text: string, known: Known, isText: boolean): Span[] {
  const line = flat(text)
  const low = lower(line.text)
  const nets = [find(known.values, low)]
  if (isText) {
    const isEnough = (run: Span[]) => {
      const all = run.map(s => low.slice(s.from, s.to)).join('\n')
      // With text between them, headings such as `## Usage` follow each other in many files.
      const isApart = !TABLE.test(run[0]!.name) && run.some((s, i) => i > 0 && /\p{L}/u.test(low.slice(run[i - 1]!.to, s.from)))
      return all.length >= (isApart ? 60 : 40) && says(all, commonPlaces(all))
    }
    nets.push(find(known.text, low), following(find(known.lines, low), low, known.follows, isEnough, /^[^]{0,200}$/))
  }
  if (isText) {
    const words: Span[] = []
    for (const m of low.matchAll(/[a-z]{3,8}/g)) {
      const id = known.ids.get(m[0])
      if (id !== undefined) words.push({ id, name: '', from: m.index, to: m.index + m[0].length })
    }
    // With other words between them it takes five.
    nets.push(following(words, low, known.follows, () => true, /^[^a-z]*$/), following(words, low, known.follows, run => run.length > 4, /^[^]{0,200}$/))
  }
  return nets.flat().map(s => ({ ...s, from: line.from(s.from), to: line.to(s.to) }))
}

// Where something of those files stands in the text, from left to right.
function holes(text: string, known: Known): Span[] {
  const spans: Span[] = []
  for (const view of views(text)) for (const s of spansOf(view.text, known, view.isText)) spans.push({ ...s, from: view.from(s.from), to: view.to(s.to) })
  const apart: Span[] = []
  for (const s of spans.sort((a, b) => a.from - b.from || b.to - a.to)) {
    const last = apart.at(-1)
    if (last && s.from < last.to) last.to = Math.max(last.to, s.to)
    else apart.push({ ...s })
  }
  return apart
}

// A picture or a PDF in base64, and nothing else: to decode a large one takes seconds.
const PICTURE = /^(iVBORw0KGgo|\/9j\/|R0lGOD|UklGR|JVBERi0)[\w+/]*={0,2}$/

// A text, the result of a tool or a message with everything of those files taken out:
// [.env: not for Claude]. All its strings, numbers and names of fields are searched as
// one text, one to a line, because a list can hold a file line by line. What holds
// nothing of the files is given back as it is, not as a copy.
export function blank<T>(value: T, known: Known): T {
  if (isEmpty(known)) return value
  const through = (v: unknown, leaf: (v: string | number) => unknown): unknown => {
    if (typeof v === 'string' || typeof v === 'number') return leaf(v)
    if (typeof v !== 'object' || v === null) return v
    if (Array.isArray(v)) {
      const parts = v.map(part => through(part, leaf))
      return parts.every((part, i) => Object.is(part, v[i])) ? v : parts
    }
    const parts = Object.entries(v).map(([key, part]) => [key, part, leaf(key), through(part, leaf)] as const)
    return parts.every(([key, part, k, p]) => key === k && Object.is(part, p)) ? v : Object.fromEntries(parts.map(p => p.slice(2)))
  }
  const leaves: string[] = []
  through(value, v => {
    leaves.push(typeof v === 'string' && PICTURE.test(v) ? '' : String(v))
    return v
  })
  const text = leaves.join('\n')
  const found = holes(text, known)
  if (found.length === 0) return value
  let leaf = 0, start = 0, next = 0
  const shown = new Set<Span>()
  return through(value, v => {
    const end = start + leaves[leaf++]!.length
    let out = '', done = start
    for (; next < found.length && found[next]!.from < end; next++) {
      const hole = found[next]!
      out += text.slice(done, Math.max(done, hole.from)) + (shown.has(hole) ? '' : `[${hole.name}: not for Claude]`)
      shown.add(hole)
      done = Math.min(end, hole.to)
      if (hole.to > end) break // it goes on in the next one
    }
    const isWhole = done === start
    out += text.slice(done, end)
    start = end + 1
    return isWhole ? v : out
  }) as T
}
