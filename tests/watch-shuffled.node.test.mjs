// Two or three sessions and the user at work on the same files, with every step of
// theirs on the disk in a random order, and sometimes one session is cut off in the
// middle. In every such history: when a call has ended and no other one is running, no
// damage stands, and no edit of the user is lost.
//
//   node tests/watch-shuffled.node.test.mjs 1 100000     so many of them
//   node tests/watch-shuffled.node.test.mjs 71           one, with all its steps
import assert from 'node:assert/strict'
import { test } from 'node:test'
import policy from '../hooks/policy.mjs'
import { makeWatch } from '../hooks/watch.ts'
import { memory, shuffled } from './lib/disk.ts'
import { inParts } from './lib/parts.mjs'

const steps = policy['Repair.steps']
const ROOT = 'C:/Users/ann/app'
const STATE = 'C:/Users/ann/.claude/bend-guard/kept/app'
const [A, B, C, NEW, KEYS] = ['specs/a.md', 'specs/deep/b.md', 'specs/deep/c.md', 'specs/new.md', 'keys.json'].map(p => `${ROOT}/${p}`)
const DEEP = `${ROOT}/specs/deep`
const OTHER = 'C:/Users/ann/elsewhere' // no rule names it
const FILES = { [A]: 'the truth', [B]: 'b', [C]: 'cc', [KEYS]: '{"k":1}' }

const DAMAGE = [
  ['changes a', d => d.put(A, 'damage a')],
  ['changes a to the same size', d => d.put(A, 'DAMAGE!!!')],
  ['deletes a', d => d.rm(A)],
  ['deletes deep', d => d.rm(DEEP)],
  ['deletes specs', d => d.rm(`${ROOT}/specs`)],
  ['adds a file', d => d.put(`${ROOT}/specs/x.md`, 'damage x')],
  ['adds a folder', d => d.put(`${ROOT}/specs/y/z.md`, 'damage z')],
  ['makes a folder of a', d => (d.rm(A), d.put(`${A}/q.md`, 'damage q'))],
  ['makes a file of deep', d => (d.rm(DEEP), d.put(DEEP, 'damage d'))],
  ['makes a link of b', d => (d.rm(B), d.link(B))],
  ['makes a link of b to another file', d => (d.rm(B), d.link(B, `${OTHER}/a.md`))],
  ['changes the keys', d => d.put(KEYS, 'damage k')],
  ['makes a link of the keys', d => (d.rm(KEYS), d.link(KEYS, `${OTHER}/keys.json`))],
  ['makes a link of specs', d => (d.rm(`${ROOT}/specs`), d.link(`${ROOT}/specs`, OTHER))],
]
const EDITS = [[A, 'edit one'], [A, 'edit two!'], [B, 'edit of b'], [KEYS, 'edit of the keys'], [NEW, 'a new file'], [C, undefined]]

async function history(seed, trace) {
  let r = seed * 2654435761
  const random = () => ((r = (Math.imul(r ^ (r >>> 15), 2246822519) + 374761393) | 0) >>> 0) / 2 ** 32
  const upTo = n => Math.floor(random() * n)
  // In two of three histories everybody is after the same file, one step behind the other.
  const isNarrow = seed % 3 > 0
  const damage = isNarrow ? DAMAGE.filter(([what]) => / a\b/.test(what)) : DAMAGE
  const edits = isNarrow ? EDITS.filter(([path]) => path === A) : EDITS
  const disk = memory({ ...FILES, [`${OTHER}/keys.json`]: 'other keys', [`${OTHER}/a.md`]: 'other a' })
  let elsewhere = JSON.stringify(disk.all(OTHER))
  const session = (name, d) => makeWatch({ disk: d, steps, root: ROOT, folder: STATE, zones: [{ path: 'specs', line: 1 }, { path: 'keys.json', line: 2 }], isWindows: true, session: name, now: async () => disk.at.now })
  const look = async w => w.after(await w.before())
  await look(session('first', disk))

  const s = shuffled(disk, random, isNarrow ? 0.01 + random() ** 3 * 0.2 : 0.06)
  const story = []
  const told = line => void (story.push(line), trace && console.log(`   ### ${line}`))
  const traced = name => Object.fromEntries(Object.entries(s.as(name)).map(([op, f]) => [op, async (...args) => {
    const v = await f(...args).catch(e => Promise.reject(e))
    if (trace) console.log(name, op, ...args.map(a => String(a).replaceAll(ROOT, '.').replaceAll(STATE, '~').slice(0, 100)), '=>', JSON.stringify(v)?.slice(0, 120))
    return v
  }]))
  const wrong = []
  const unlike = () => JSON.stringify(disk.all(OTHER)) === elsewhere || wrong.push(`what no rule names was written, after: ${story.at(-1)}`)
  const act = async (who, line, f, wait = 12) => {
    for (let n = upTo(isNarrow ? 3 : wait); n >= 0; n--) await s.turn(who)
    disk.at.now += 7
    unlike()
    told(line)
    try {
      f()
    } catch {
      // such as a file in a folder that is a file now: it does not happen
    }
    // A program can go there through its link. The watch may not.
    elsewhere = JSON.stringify(disk.all(OTHER))
  }

  const standing = () => ({ ...Object.fromEntries(Object.entries(disk.all(`${ROOT}/specs`)).filter(([, t]) => t !== '<dir>').map(([p, t]) => [`${ROOT}/specs/${p}`, t])), [KEYS]: disk.get(KEYS) })
  const damaged = () => {
    const now = standing()
    return [...new Set([...Object.keys(now), ...wanted.keys()])].filter(p => !(wanted.get(p) ?? [undefined]).includes(now[p])).map(p => `${p} is ${now[p]} after: ${story.at(-1)}`)
  }
  let running = 0
  const work = async name => {
    const w = session(name, traced(name))
    for (let n = upTo(isNarrow ? 4 : 25); n > 0; n--) await s.turn(name)
    for (let n = 0; n < 2; n++) {
      running++
      const open = await w.before().catch(() => undefined) // as in register.tsx: that stops no call
      told(`${name} runs`)
      const [what, f] = damage[upTo(damage.length)]
      // Between the look for a link on the way and the write behind it nobody can keep one
      // out, so here no program makes one while another call runs.
      const isOut = () => running > 1 && /link of specs/.test(what)
      if (random() < 0.7) await act(name, `${name} ${what}`, () => isOut() || f(disk))
      if (open) await w.after(open).catch(() => undefined)
      running--
      told(`${name} is over`)
      if (running === 0) wrong.push(...damaged())
      await act(name, `${name} waits`, () => undefined)
    }
  }
  // What the user has made of each path. `calm`: while no call was running.
  const wanted = new Map(Object.entries(FILES).map(([path, text]) => [path, [text]]))
  const calm = new Map()
  const person = async () => {
    for (let n = 1 + upTo(2); n > 0; n--) {
      const [path, text] = edits[upTo(edits.length)]
      await act('person', `the user makes ${path.slice(ROOT.length)} ${text ?? 'go'}`, () => {
        if (disk.get(`${ROOT}/specs`) === OTHER || disk.get(KEYS)?.startsWith(OTHER)) return // nor while a link stands there
        if (text === undefined) disk.get(path) !== undefined && disk.rm(path)
        else if (Object.keys(disk.all(path)).length > 0) return // a folder is there
        else disk.put(path, text)
        wanted.set(path, [...(wanted.get(path) ?? [undefined]), text])
        calm.delete(path)
        if (running === 0) calm.set(path, text)
      }, 40)
    }
  }
  const isCut = seed % 4 === 0
  if (isCut) s.stopAt('one', 1 + upTo(140), () => told('one is cut off'))
  await s.during([work('one'), work('two'), ...(seed % 5 === 0 ? [work('three')] : []), person()])

  disk.at.now += isCut ? 600_000 : 1000
  const last = session('last', disk)
  await look(last)
  await look(last)
  told('the next session')
  unlike()
  wrong.push(...damaged())
  const now = standing()
  const kept = Object.values(disk.all(`${STATE}/changed`))
  const lost = [...calm].filter(([p, t]) => t !== undefined && now[p] !== t && !kept.includes(t)).map(([, t]) => `lost: ${t}`)
  return [...wrong, ...lost].slice(0, 1).map(x => `seed ${seed}: ${x}\n${story.join(', ')}`)
}

const [from, to] = process.argv.slice(2).map(Number)
if (from) {
  let bad = 0
  for (let seed = from; seed <= (to ?? from); seed++) for (const line of await history(seed, to === undefined)) bad++ < 10 && console.log(line)
  console.log(`${(to ?? from) - from + 1} histories, ${bad} of them end wrong`)
  process.exitCode = bad > 0 ? 1 : 0
} else
  // In processes of their own, because the test runner makes every promise slow.
  test('no damage stays and no edit is lost, in whatever order things happen', async () => assert.equal(await inParts(import.meta.filename, 20_000), ''))
