// The watch over a disk in memory: what a program does to a protected file does not
// last, what the user does is not lost.
import { expect, test } from 'claude-code/testing'

import policy from '../hooks/policy.mjs'
import { type Change, type Open, type Watch, copiesIn, makeWatch } from '../hooks/watch.ts'
import { type Memory, memory } from './lib/disk.ts'

const steps = policy['Repair.steps']
const ROOT = 'C:/Users/ann/app'
const STATE = 'C:/Users/ann/.claude/bend-guard/kept/app'
const A = `${ROOT}/specs/a.md`
const FILES = { [A]: 'the truth', [`${ROOT}/specs/api/b.md`]: 'b', [`${ROOT}/specs/api/c.md`]: 'c', [`${ROOT}/keys.json`]: '{"k":1}', [`${ROOT}/src/x.ts`]: 'x' }

function world(files: Record<string, string> = FILES) {
  const disk = memory(files)
  const session = (name: string, more: object = {}): Watch =>
    makeWatch({ disk, steps, root: ROOT, folder: STATE, zones: [{ path: 'specs', line: 1 }, { path: 'keys.json', line: 2 }], isWindows: true, session: name, now: async () => disk.at.now, ...more })
  return { disk, session }
}
// One call that does something to the disk.
async function call(w: Watch, disk: Memory, act: () => void): Promise<{ open: Open; changes: Change[] }> {
  const open = await w.before()
  disk.at.now += 1000
  act()
  disk.at.now += 1000
  return { open, changes: await w.after(open) }
}
// The versions that were put back, and those that were replaced by a newer one.
const kept = (disk: Memory) => Object.entries(disk.all(`${STATE}/changed`)).flatMap(([p, t]) => (p.endsWith('what.json') ? copiesIn(t)!.map(c => disk.get(`${STATE}/${c}`)!) : t === '<dir>' ? [] : [t]))
const said = (cs: readonly Change[]) => cs.map(c => `${c.path} ${c.what}${c.failed ? ` FAILED ${c.failed}` : ''}`).sort()

test('whatever a program does to a protected file, it is as before after the call, and nothing is lost', async () => {
  const cases: [string, (d: Memory) => void, string[]][] = [
    ['changed', d => d.put(`${ROOT}/specs/a.md`, 'a lie'), ['specs/a.md changed']],
    ['the same size', d => d.put(`${ROOT}/specs/a.md`, 'THE TRUTH'), ['specs/a.md changed']],
    ['emptied', d => d.put(`${ROOT}/keys.json`, ''), ['keys.json changed']],
    ['deleted', d => d.rm(`${ROOT}/specs/api/b.md`), ['specs/api/b.md deleted']],
    ['added', d => d.put(`${ROOT}/specs/new/deep/n.md`, 'new'), ['specs/new/deep/n.md added']],
    ['the whole folder gone', d => d.rm(`${ROOT}/specs`), ['specs/a.md deleted', 'specs/api/b.md deleted', 'specs/api/c.md deleted']],
    ['moved', d => (d.put(`${ROOT}/specs/old/b.md`, 'b'), d.rm(`${ROOT}/specs/api/b.md`)), ['specs/api/b.md deleted', 'specs/old/b.md added']],
    ['a folder in the place of a file', d => (d.rm(`${ROOT}/specs/a.md`), d.put(`${ROOT}/specs/a.md/in.txt`, 'in')), ['specs/a.md/in.txt added']],
    ['a file in the place of a folder', d => (d.rm(`${ROOT}/specs/api`), d.put(`${ROOT}/specs/api`, 'file')), ['specs/api/b.md deleted', 'specs/api/c.md deleted']],
    ['a link in the place of a file', d => (d.rm(`${ROOT}/specs/a.md`), d.link(`${ROOT}/specs/a.md`)), ['specs/a.md changed']],
    ['an empty folder', d => (d.put(`${ROOT}/specs/e/x`, ''), d.rm(`${ROOT}/specs/e/x`)), ['specs/e added']],
    ['an empty folder gone', d => d.rm(`${ROOT}/specs/empty/deep`), ['specs/empty/deep deleted']],
  ]
  for (const [name, act, want] of cases) {
    const { disk, session } = world()
    disk.put(`${ROOT}/specs/empty/deep/x`, '')
    disk.rm(`${ROOT}/specs/empty/deep/x`)
    const w = session('one')
    await call(w, disk, () => undefined)
    const before = disk.all(ROOT)
    const { changes } = await call(w, disk, () => act(disk))
    expect([name, disk.all(ROOT)]).toEqual([name, before])
    expect([name, said(changes)]).toEqual([name, want])
    // what had been written there is kept, and a second look finds nothing
    for (const lost of ['a lie', 'THE TRUTH', 'new', 'in', 'file']) if (JSON.stringify(cases.find(c => c[0] === name)![1].toString()).includes(`'${lost}'`)) expect([name, kept(disk).includes(lost)]).toEqual([name, true])
    const next = await call(w, disk, () => undefined)
    expect([name, next.changes, next.open.repaired, next.open.learned]).toEqual([name, [], [], []])
    await w.end()
    expect(Object.keys(disk.all(`${STATE}/open`))).toEqual([])
  }
})

test('files that no rule names are free', async () => {
  const { disk, session } = world()
  const { changes } = await call(session('one'), disk, () => (disk.put(`${ROOT}/src/x.ts`, 'y'), disk.put(`${ROOT}/specs-old/a.md`, 'z')))
  expect([changes, disk.get(`${ROOT}/src/x.ts`), disk.get(`${ROOT}/specs-old/a.md`)]).toEqual([[], 'y', 'z'])
})

test("the user's own edit between two calls stays, and the version before it is kept", async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  disk.at.now += 60_000
  disk.put(`${ROOT}/specs/a.md`, 'my edit')
  disk.rm(`${ROOT}/specs/api/b.md`)
  disk.put(`${ROOT}/specs/mine.md`, 'mine')
  const { open, changes } = await call(w, disk, () => disk.put(`${ROOT}/specs/mine.md`, 'damage'))
  expect([open.learned.sort(), said(changes)]).toEqual([['specs/a.md', 'specs/api/b.md'], ['specs/mine.md changed']])
  expect([disk.get(`${ROOT}/specs/a.md`), disk.get(`${ROOT}/specs/api/b.md`), disk.get(`${ROOT}/specs/mine.md`)]).toEqual(['my edit', undefined, 'mine'])
  expect(kept(disk).sort()).toEqual(['b', 'damage', 'the truth'])
})

test('the user can take a version that was put back after all', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => (disk.put(`${ROOT}/specs/a.md`, 'mine after all'), disk.rm(`${ROOT}/specs/api/b.md`)))
  expect(disk.get(`${ROOT}/specs/a.md`)).toBe('the truth')
  const [latest] = await w.history()
  expect([latest!.how, said(latest!.changes)]).toEqual(['put back', ['specs/a.md changed', 'specs/api/b.md deleted']])
  expect(said(await w.keep())).toEqual(['specs/a.md changed', 'specs/api/b.md deleted'])
  const next = await call(w, disk, () => undefined)
  expect([next.changes, disk.get(`${ROOT}/specs/a.md`), disk.get(`${ROOT}/specs/api/b.md`)]).toEqual([[], 'mine after all', undefined])
  // Once more, there is nothing left to take.
  expect(await w.keep()).toEqual([])
})

test('what the user has written since does not go when they take a change', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => (disk.put(`${ROOT}/specs/a.md`, 'by a program'), disk.rm(`${ROOT}/specs/api/b.md`), disk.rm(`${ROOT}/specs/api/c.md`), disk.put(`${ROOT}/specs/api/c.md/in.txt`, 'in')))
  disk.put(`${ROOT}/specs/a.md`, 'an hour of my own work')
  expect(said(await w.keep())).toEqual(['specs/a.md changed FAILED it was changed since, and stays as it is now', 'specs/api/b.md deleted', 'specs/api/c.md/in.txt added'])
  expect([disk.get(`${ROOT}/specs/a.md`), disk.get(`${ROOT}/specs/api/b.md`), disk.get(`${ROOT}/specs/api/c.md/in.txt`)]).toEqual(['an hour of my own work', undefined, 'in'])
  // A file in the place of a folder.
  await call(w, disk, () => (disk.rm(`${ROOT}/specs/api`), disk.put(`${ROOT}/specs/api`, 'a file')))
  expect(said(await w.keep())).toEqual(['specs/api/c.md/in.txt deleted'])
  expect(disk.get(`${ROOT}/specs/api`)).toBe('a file')
})

test('written again with the same content, or only touched: no word about it', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  for (let i = 0; i < 2; i++) expect((await call(w, disk, () => disk.put(`${ROOT}/specs/a.md`, 'the truth'))).changes).toEqual([])
  disk.put(`${ROOT}/specs/a.md`, 'the truth')
  const { open } = await call(w, disk, () => undefined)
  expect([open.learned, Object.keys(disk.all(`${STATE}/changed`))]).toEqual([[], []])
})

test('two calls of one session at once are both told', async () => {
  const { disk, session } = world()
  const w = session('one')
  const a = await w.before()
  const b = await w.before()
  disk.at.now += 1000
  disk.put(`${ROOT}/specs/a.md`, 'a lie')
  expect([said(await w.after(b)), said(await w.after(a))]).toEqual([['specs/a.md changed'], ['specs/a.md changed']])
  expect(disk.get(`${ROOT}/specs/a.md`)).toBe('the truth')
})

test('two calls that end at once put a file back once', async () => {
  const { disk, session } = world()
  const w = session('one')
  const open = await Promise.all([1, 2, 3].map(() => w.before()))
  disk.at.now += 1000
  disk.put(`${ROOT}/specs/a.md`, 'a lie')
  expect((await Promise.all(open.map(o => w.after(o)))).map(said)).toEqual([['specs/a.md changed'], ['specs/a.md changed'], ['specs/a.md changed']])
  expect([(await w.history()).length, disk.get(`${ROOT}/specs/a.md`)]).toEqual([1, 'the truth'])
})

test('a program that goes on writing: the file is put back at the next call too, and never taken for approved', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  const move = disk.move
  let times = 2 // it is tried twice
  disk.move = async (from, to) => {
    await move(from, to)
    if (to === `${ROOT}/specs/a.md` && times-- > 0) disk.put(to, 'damage again')
  }
  expect(said((await call(w, disk, () => disk.put(`${ROOT}/specs/a.md`, 'damage'))).changes)).toEqual(['specs/a.md changed FAILED it was changed again at once'])
  const next = await call(w, disk, () => undefined)
  expect([said(next.open.repaired), next.open.learned, disk.get(`${ROOT}/specs/a.md`)]).toEqual([['specs/a.md changed'], [], 'the truth'])
})

test('the time of a copy can be rounded up to the next millisecond', async () => {
  const { disk, session } = world()
  disk.put(`${ROOT}/specs/a.md`, 'the truth', 1_766_000_000_000.9998)
  const w = session('one')
  for (let i = 0; i < 2; i++) expect(said((await call(w, disk, () => disk.put(`${ROOT}/specs/a.md`, 'damage'))).changes)).toEqual(['specs/a.md changed'])
  expect((await call(w, disk, () => undefined)).open.learned).toEqual([])
})

test('on Windows capitals count for nothing, also in the rule', async () => {
  const { disk, session } = world()
  await call(session('one'), disk, () => undefined)
  const count = () => JSON.parse(disk.get(`${STATE}/truth.json`)!).files.length
  const before = count()
  const { open, changes } = await call(session('two', { zones: [{ path: 'SPECS', line: 1 }] }), disk, () => disk.put(`${ROOT}/Specs/A.md`, 'damage'))
  expect([open.learned, said(changes), disk.get(`${ROOT}/specs/a.md`)]).toEqual([[], ['SPECS/a.md changed'], 'the truth'])
  expect(count()).toBe(before)
})

test('two sessions that write the truth at once: neither loses what the other learned', async () => {
  const { disk, session } = world()
  await call(session('one'), disk, () => undefined)
  const [a, b] = [session('aaaa'), session('bbbb')]
  disk.put(`${ROOT}/specs/a.md`, 'my edit')
  const write = disk.write
  disk.write = async (path, t, v) => {
    if (!path.endsWith('truth.json')) return write(path, t, v)
    disk.write = write
    disk.put(`${ROOT}/specs/late.md`, 'late')
    disk.rm(`${STATE}/open`)
    await call(b, disk, () => undefined)
    return write(path, t, v)
  }
  await call(a, disk, () => undefined)
  expect(JSON.parse(disk.get(`${STATE}/truth.json`)!).files.map((f: string[]) => f[0])).toEqual(expect.arrayContaining(['specs/late.md', 'specs/a.md']))
  expect((await call(a, disk, () => disk.rm(`${ROOT}/specs`))).changes.length).toBe(4)
  expect([disk.get(`${ROOT}/specs/late.md`), disk.get(`${ROOT}/specs/a.md`)]).toEqual(['late', 'my edit'])
})

test('a session that was cut off: its damage is put back by the next one, and what the user did later is not', async () => {
  const { disk, session } = world()
  await call(session('one'), disk, () => undefined)
  const dead = session('dead')
  await dead.before()
  disk.at.now += 1000
  disk.put(`${ROOT}/specs/a.md`, 'damage')
  disk.rm(`${ROOT}/specs/api/c.md`)
  // the machine is off for a day; then the user edits another file
  disk.at.now += 86_400_000
  disk.put(`${ROOT}/specs/api/b.md`, 'my edit')
  disk.at.now += 60_000
  const { open, changes } = await call(session('two'), disk, () => undefined)
  expect([said(open.repaired), open.learned, changes]).toEqual([['specs/a.md changed', 'specs/api/c.md deleted'], ['specs/api/b.md'], []])
  expect([disk.get(`${ROOT}/specs/a.md`), disk.get(`${ROOT}/specs/api/b.md`), disk.get(`${ROOT}/specs/api/c.md`), Object.keys(disk.all(`${STATE}/open`))]).toEqual(['the truth', 'my edit', 'c', []])
})

test('what a session that was cut off has left with an old time, or behind a link, is damage too', async () => {
  const { disk, session } = world({ ...FILES, 'D:/old/keys.json': 'other keys' })
  await call(session('one'), disk, () => undefined)
  await session('gone').before()
  disk.at.now += 1000
  disk.put(`${ROOT}/specs/a.md`, 'from an archive', disk.at.now - 86_400_000)
  disk.rm(`${ROOT}/keys.json`)
  disk.link(`${ROOT}/keys.json`, 'D:/old/keys.json')
  disk.at.now += 600_000
  const { open } = await call(session('two'), disk, () => undefined)
  expect([said(open.repaired), open.learned]).toEqual([['keys.json deleted', 'specs/a.md changed'], []])
  expect([disk.get(`${ROOT}/specs/a.md`), disk.get(`${ROOT}/keys.json`), disk.get('D:/old/keys.json')]).toEqual(['the truth', '{"k":1}', 'other keys'])
})

test('a call that goes on keeps the others from learning as long as its session lives', async () => {
  const { disk, session } = world()
  const [w, x] = [session('one'), session('two')]
  const long = await w.before()
  for (let i = 0; i < 20; i++) (disk.at.now += 30_000), await w.beat()
  disk.put(`${ROOT}/specs/a.md`, 'damage of the server')
  const { open } = await call(x, disk, () => undefined)
  expect([open.learned, open.repaired, disk.get(`${ROOT}/specs/a.md`)]).toEqual([[], [], 'damage of the server'])
  expect(said(await w.after(long))).toEqual(['specs/a.md changed'])
  expect(disk.get(`${ROOT}/specs/a.md`)).toBe('the truth')
})

test('when the copy of a file is gone, what stands there stays, and the user hears of it', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  const { changes } = await call(w, disk, () => (disk.rm(`${STATE}/files`), disk.put(`${ROOT}/specs/a.md`, 'damage')))
  expect([said(changes), disk.get(`${ROOT}/specs/a.md`)]).toEqual([['specs/a.md changed FAILED there is no copy of it'], 'damage'])
})

test('a file that is held is put back as soon as it is free', async () => {
  const { disk, session } = world()
  const w = session('one')
  const { changes } = await call(w, disk, () => (disk.put(`${ROOT}/specs/a.md`, 'damage'), disk.held.add(`${ROOT}/specs/a.md`)))
  expect(said(changes)).toEqual(['specs/a.md changed FAILED EBUSY: C:/Users/ann/app/specs/a.md'])
  const second = await call(w, disk, () => undefined)
  expect([second.open.repaired.length, second.open.learned, disk.get(`${ROOT}/specs/a.md`)]).toEqual([1, [], 'damage'])
  disk.held.clear()
  const third = await call(session('two'), disk, () => undefined)
  expect([said(third.open.repaired), disk.get(`${ROOT}/specs/a.md`)]).toEqual([['specs/a.md changed'], 'the truth'])
  expect((await call(w, disk, () => undefined)).open.repaired).toEqual([])
})

test('a file that cannot be copied is named, and is covered once it can', async () => {
  const { disk, session } = world()
  disk.secret.add(`${ROOT}/specs/a.md`)
  const w = session('one')
  const { open } = await call(w, disk, () => undefined)
  expect([open.uncovered, open.unclear]).toEqual([['specs/a.md'], []])
  disk.secret.clear()
  expect((await call(w, disk, () => undefined)).open.uncovered).toEqual([])
  expect(said((await call(w, disk, () => disk.put(`${ROOT}/specs/a.md`, 'x'))).changes)).toEqual(['specs/a.md changed'])
  expect(disk.get(`${ROOT}/specs/a.md`)).toBe('the truth')
})

test('a state that is damaged is built anew from what stands there', async () => {
  const { disk, session } = world()
  await call(session('one'), disk, () => undefined)
  disk.put(`${STATE}/truth.json`, '{ "files": [')
  const w = session('two')
  await call(w, disk, () => undefined)
  expect(said((await call(w, disk, () => disk.rm(`${ROOT}/specs`))).changes).length).toBe(3)
  expect(disk.get(`${ROOT}/specs/a.md`)).toBe('the truth')
})

test('a folder that cannot be read is named, and everything else is watched', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  disk.secret.add(`${ROOT}/specs/api`)
  const { open, changes } = await call(w, disk, () => (disk.put(`${ROOT}/specs/a.md`, 'damage'), disk.rm(`${ROOT}/keys.json`)))
  expect([open.uncovered, open.learned, said(changes)]).toEqual([['specs/api'], [], ['keys.json deleted', 'specs/a.md changed']])
  disk.secret.clear()
  expect((await call(w, disk, () => undefined)).open).toMatchObject({ uncovered: [], learned: [], repaired: [] })
})

test('what programs keep beside the files that they read is left alone', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  const { changes } = await call(w, disk, () => (disk.put(`${ROOT}/specs/__pycache__/a.pyc`, 'x'), disk.put(`${ROOT}/specs/api/.DS_Store`, 'x'), disk.put(`${ROOT}/specs/x.md`, 'x')))
  expect([said(changes), disk.get(`${ROOT}/specs/__pycache__/a.pyc`)]).toEqual([['specs/x.md added'], 'x'])
  expect((await call(w, disk, () => undefined)).open.learned).toEqual([])
})

test('a link that a program puts in the way does not lead the repair to other files', async () => {
  const other = 'D:/shared'
  const { disk, session } = world({ ...FILES, [`${other}/keys.json`]: 'the other keys', [`${other}/a.md`]: 'the other text', [`${ROOT}/config/app/x.json`]: 'x' })
  const w = session('one', { zones: [{ path: 'specs', line: 1 }, { path: 'keys.json', line: 2 }, { path: 'config/app/x.json', line: 3 }] })
  await call(w, disk, () => undefined)
  const before = [disk.all(`${ROOT}/specs`), disk.all(other)]
  disk.link(`${other}/app`, other)
  const { changes } = await call(w, disk, () => {
    disk.rm(`${ROOT}/keys.json`)
    disk.link(`${ROOT}/keys.json`, `${other}/keys.json`)
    disk.rm(`${ROOT}/specs`)
    disk.link(`${ROOT}/specs`, other)
    disk.rm(`${ROOT}/config`)
    disk.link(`${ROOT}/config`, other)
  })
  // A link behind the new one is not ours.
  expect(disk.get(`${other}/app`)).toBe(other)
  disk.rm(`${other}/app`)
  expect([disk.all(`${ROOT}/specs`), disk.all(other)]).toEqual(before)
  expect([disk.get(`${ROOT}/keys.json`), disk.get(`${ROOT}/config/app/x.json`), changes.filter(c => c.failed)]).toEqual(['{"k":1}', 'x', []])
})

// The disk in memory can make links where it is not one of Windows.
const linux = (files: Record<string, string>, zones: string[]) => {
  const disk = memory(files, false)
  const w = makeWatch({ disk, steps, root: '/app', folder: '/state', zones: zones.map((path, i) => ({ path, line: i + 1 })), isWindows: false, session: 'one', now: async () => disk.at.now })
  return { disk, w }
}

test('a file behind a link of the user is protected where it stands, and the link too', async () => {
  for (const isWindows of [false, true]) {
    const { disk, w } = linux({ '/app/AGENTS.md': 'be kind', '/app/OTHER.md': 'other', '/shared/x.json': 'x' }, ['CLAUDE.md', 'config/x.json'])
    if (isWindows) disk.makeLink = memory().makeLink
    disk.link('/app/CLAUDE.md', '/app/AGENTS.md')
    disk.link('/app/config', '/shared')
    await call(w, disk, () => undefined)
    const both = await call(w, disk, () => (disk.put('/app/AGENTS.md', 'damage'), disk.rm('/shared/x.json')))
    expect([said(both.changes), disk.get('/app/AGENTS.md'), disk.get('/shared/x.json'), disk.get('/app/CLAUDE.md')]).toEqual([['CLAUDE.md changed', 'config/x.json deleted'], 'be kind', 'x', '/app/AGENTS.md'])
    // It leads somewhere else, is gone, or a file or a folder stands there.
    for (const act of [
      () => (disk.rm('/app/CLAUDE.md'), disk.link('/app/CLAUDE.md', '/app/OTHER.md')),
      () => disk.rm('/app/CLAUDE.md'),
      () => (disk.rm('/app/CLAUDE.md'), disk.put('/app/CLAUDE.md', 'be rude')),
    ]) {
      const { changes } = await call(w, disk, act)
      expect([changes.map(c => c.path), changes.map(c => c.failed)]).toEqual([['CLAUDE.md'], [undefined]])
      expect([disk.get('/app/OTHER.md'), disk.get('/app/AGENTS.md')]).toEqual(['other', 'be kind'])
      expect((await call(w, disk, () => undefined)).changes).toEqual([])
      // Where no link can be made, its text stands there.
      expect(disk.get('/app/CLAUDE.md')).toBe(isWindows ? 'be kind' : '/app/AGENTS.md')
      if (isWindows) expect(changes[0]!.note).toBe('CLAUDE.md was a link to /app/AGENTS.md, and bend-guard cannot make one here')
      if (isWindows) break
    }
    await call(w, disk, () => disk.rm('/app/config'))
    expect(disk.get('/app/config')).toBe(isWindows ? '' : '/shared')
    expect([disk.get('/app/config/x.json'), disk.get('/shared/x.json')]).toEqual(['x', 'x'])
  }
})

test('links of the user are known before a file is behind them, and when they move a folder', async () => {
  const { disk, w } = linux({ '/web/index.js': 'x', '/app/specs/a.md': 'a' }, ['packages/web/.env', 'specs'])
  disk.link('/app/packages/web', '/web')
  await call(w, disk, () => undefined)
  const { changes } = await call(w, disk, () => disk.put('/web/.env', 'KEY=1'))
  expect([said(changes), disk.get('/web/.env'), disk.get('/app/packages/web'), disk.get('/web/index.js')]).toEqual([['packages/web/.env added'], undefined, '/web', 'x'])
  // The same files, now behind a link.
  const time = (await disk.stat('/app/specs/a.md'))!.mtimeMs
  disk.rm('/app/specs')
  disk.put('/shared/a.md', 'a', time)
  disk.link('/app/specs', '/shared')
  await call(w, disk, () => undefined)
  expect(said((await call(w, disk, () => disk.put('/shared/a.md', 'damage'))).changes)).toEqual(['specs/a.md changed'])
  expect([disk.get('/app/specs'), disk.get('/shared/a.md')]).toEqual(['/shared', 'a'])
})

test('a link in a protected folder comes back, and nothing is written through one', async () => {
  const { disk, w } = linux({ '/app/specs/a.md': 'a', '/app/src/x.js': 'precious' }, ['specs'])
  disk.link('/app/specs/latest.md', 'a.md')
  await call(w, disk, () => undefined)
  const { changes } = await call(w, disk, () => (disk.rm('/app/specs/latest.md'), disk.rm('/app/specs/a.md'), disk.link('/app/specs/a.md', '/app/src/x.js'), disk.link('/app/specs/more.md', '/app/src/x.js')))
  expect(said(changes)).toEqual(['specs/a.md changed', 'specs/latest.md deleted', 'specs/more.md added'])
  expect([disk.get('/app/specs/latest.md'), disk.get('/app/specs/a.md'), disk.get('/app/src/x.js'), disk.get('/app/specs/more.md')]).toEqual(['a.md', 'a', 'precious', undefined])
  // Where none can be made, that is said once.
  disk.makeLink = memory().makeLink
  const second = await call(w, disk, () => disk.rm('/app/specs/latest.md'))
  expect(second.changes).toEqual([{ path: 'specs/latest.md', line: 1, what: 'deleted', failed: 'it was a link, and bend-guard cannot make one here', isOver: true }])
  const third = await call(w, disk, () => undefined)
  expect([third.open.repaired, third.changes]).toEqual([[], []])
})

test('a new folder goes with the caches that programs have put into it', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  const { changes } = await call(w, disk, () => (disk.put(`${ROOT}/specs/pkg/a.py`, 'x'), disk.put(`${ROOT}/specs/pkg/__pycache__/deep/a.pyc`, 'x')))
  expect([said(changes), Object.keys(disk.all(`${ROOT}/specs`)).filter(p => p.includes('pkg'))]).toEqual([['specs/pkg/a.py added'], []])
  expect((await call(w, disk, () => undefined)).open.repaired).toEqual([])
})

test('a call that the user stops can be looked at once more', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  const open = await w.before()
  disk.put(`${ROOT}/specs/a.md`, 'damage')
  disk.rm(`${ROOT}/keys.json`)
  // From now on nothing on the disk answers.
  const real = { ...disk }
  const cut = (): void => void Object.assign(disk, Object.fromEntries(['read', 'bytes', 'list', 'stat', 'real'].map(op => [op, async () => undefined])), Object.fromEntries(['write', 'copy', 'clone', 'clear', 'inBulk', 'move', 'remove'].map(op => [op, async () => Promise.reject(new Error('aborted'))])))
  cut()
  await expect(w.after(open, () => true)).rejects.toThrow()
  Object.assign(disk, real)
  // The same in the middle of it.
  const copy = disk.copy
  disk.copy = async (from, to) => (await copy(from, to), cut())
  await expect(w.after(open, () => true)).rejects.toThrow()
  Object.assign(disk, real)
  expect(said(await w.after(open))).toContain('keys.json deleted')
  expect([disk.get(`${ROOT}/specs/a.md`), disk.get(`${ROOT}/keys.json`)]).toEqual(['the truth', '{"k":1}'])
  // Stopped before it began: its marker does not stay.
  const list = disk.list
  disk.list = async path => (cut(), list(path))
  await expect(w.before(() => true)).rejects.toThrow()
  Object.assign(disk, real)
  disk.put(`${ROOT}/specs/a.md`, 'an edit')
  expect((await call(w, disk, () => undefined)).open.learned).toEqual(['specs/a.md'])
  await w.end()
  expect(Object.keys(disk.all(`${STATE}/open`))).toEqual([])
})

test('when a program deletes all copies, the user hears of that, and new ones are made', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  const open = await w.before()
  disk.rm(STATE)
  await expect(w.after(open)).rejects.toThrow('the copies of the protected files were deleted')
  await call(w, disk, () => undefined)
  expect(said((await call(w, disk, () => disk.rm(`${ROOT}/keys.json`))).changes)).toEqual(['keys.json deleted'])
})

test('a file that may not be written is replaced, and all have the rights that they had', async () => {
  const { disk, session } = world()
  const paths = ['specs', 'specs/a.md', 'specs/api', 'specs/api/b.md', 'specs/api/c.md', 'keys.json'].map(p => `${ROOT}/${p}`)
  const modes = new Map(paths.map((p, i) => [p, ['755', '644', '700', '640', '755', '600'][i]!]))
  await disk.chmod(modes)
  const w = session('one')
  await call(w, disk, () => undefined)
  const { changes } = await call(w, disk, () => {
    disk.put(`${ROOT}/specs/a.md`, 'damage')
    disk.fixed.add(`${ROOT}/specs/a.md`)
    disk.put(`${ROOT}/specs/api/b.md`, 'damage')
    disk.rm(`${ROOT}/specs/api/c.md`)
    disk.rm(`${ROOT}/keys.json`)
  })
  expect([changes.filter(c => c.failed), disk.get(`${ROOT}/specs/a.md`), disk.get(`${ROOT}/keys.json`)]).toEqual([[], 'the truth', '{"k":1}'])
  expect(await disk.modes(paths)).toEqual(modes)
  await call(w, disk, () => (disk.rm(`${ROOT}/specs`), disk.put(`${ROOT}/keys.json`, 'damage'), void disk.chmod(new Map([[`${ROOT}/keys.json`, '777']]))))
  expect(await disk.modes(paths)).toEqual(modes)
})

// Many files of one folder go together, by programs of the system.
const MANY = Object.fromEntries(['-rf.md', 'a b.md', 'two\nlines.md', 'grün, 緑.md', ...Array.from({ length: 30 }, (_, i) => `${i}.md`)].flatMap((name, i) => ['specs', 'specs/deep/er'].map(folder => [`${ROOT}/${folder}/${name}`, `${folder} ${i}`])))
const withTimes = async (disk: Memory) => Promise.all(Object.entries(disk.all(`${ROOT}/specs`)).sort().map(async ([p, text]) => [p, text, text === '<dir>' ? 0 : Math.trunc((await disk.stat(`${ROOT}/specs/${p}`))!.mtimeMs)]))

test('many files at once: each is as before with its time, and what stood there is kept', async () => {
  const all = Object.keys(MANY)
  const half = (disk: Memory) => ({ inBulk: async (_: string, folders: readonly { to: string; names: readonly string[] }[]) => folders.forEach(f => f.names.forEach(n => disk.put(`${f.to}/${n}`, 'half'))) })
  // What the programs of the system do: all, nothing, or bad copies.
  for (const programs of [() => ({}), () => ({ inBulk: async () => undefined }), half]) {
    const { disk, session } = world(MANY)
    let single = 0
    const counted = { ...disk, copy: (from: string, to: string) => (single++, disk.copy(from, to)), move: (from: string, to: string) => (single += from.endsWith('.json') ? 0 : 1, disk.move(from, to)) }
    const w = session('one', { disk: { ...counted, ...programs(disk) } })
    await call(w, disk, () => undefined)
    const start = await withTimes(disk)
    for (const [act, texts, count] of [
      [() => disk.rm(`${ROOT}/specs`), [], all.length],
      [() => all.forEach((f, i) => disk.put(f, `bad ${i}`)), all.map((_, i) => `bad ${i}`), all.length],
      [() => all.forEach((f, i) => disk.put(`${f}.new`, `new ${i}`)), all.map((_, i) => `new ${i}`), all.length],
    ] as const) {
      const before = kept(disk)
      single = 0
      expect((await call(w, disk, act)).changes.length).toBe(count)
      expect(await withTimes(disk)).toEqual(start)
      expect(kept(disk).slice(before.length).sort()).toEqual([...texts].sort())
      if (Object.keys(programs(disk)).length === 0) expect(single).toBe(0)
    }
  }
})

test('many edits of the user at once are learned, and the versions before them stay among the copies', async () => {
  const { disk, session } = world(MANY)
  const w = session('one')
  await call(w, disk, () => undefined)
  for (const f of Object.keys(MANY)) disk.put(f, `mine: ${f}`)
  const { open } = await call(w, disk, () => Object.keys(MANY).forEach(f => disk.put(f, 'bad')))
  expect(open.learned.length).toBe(Object.keys(MANY).length)
  for (const f of Object.keys(MANY)) expect(disk.get(f)).toBe(`mine: ${f}`)
  expect(kept(disk).sort()).toEqual([...Object.values(MANY), ...Object.keys(MANY).map(() => 'bad')].sort())
})

test('of many files the one that a program holds open is named, and the others are put back', async () => {
  const { disk, session } = world(MANY)
  const w = session('one')
  await call(w, disk, () => undefined)
  const held = `${ROOT}/specs/7.md`
  const { changes } = await call(w, disk, () => (Object.keys(MANY).forEach(f => disk.put(f, 'bad')), disk.held.add(held)))
  expect(changes.filter(c => c.failed).map(c => c.path)).toEqual(['specs/7.md'])
  for (const [f, text] of Object.entries(MANY)) expect(disk.get(f)).toBe(f === held ? 'bad' : text)
  disk.held.clear()
  await call(w, disk, () => undefined)
  expect(disk.get(held)).toBe(MANY[held])
})

test('of folders with too many files the user hears at once', async () => {
  const { disk, session } = world({ ...FILES, ...Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`${ROOT}/specs/${'x'.repeat(14_000)}${i}`, ''])) })
  await expect(session('one').before()).rejects.toThrow('the rules name folders with 306 files, and that is more than bend-guard can hold')
  expect(Object.keys(disk.all(STATE)).filter(p => p.includes('/'))).toEqual([])
})

test('what the user did while the rules were off stays, also when a call from before goes on', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  const server = await w.before()
  disk.at.now += 60_000
  disk.put(`${ROOT}/specs/a.md`, 'as the user asked')
  expect(await session('one').adopt()).toEqual({ files: expect.any(Array), uncovered: [] })
  expect([await w.after(server), disk.get(`${ROOT}/specs/a.md`)]).toEqual([[], 'as the user asked'])
  expect(said((await call(w, disk, () => disk.put(`${ROOT}/specs/a.md`, 'damage'))).changes)).toEqual(['specs/a.md changed'])
  expect(disk.get(`${ROOT}/specs/a.md`)).toBe('as the user asked')
})

test('of a large file that is written all the time only one former version is kept', async () => {
  const { disk, session } = world()
  const w = session('one')
  for (const [size, copies] of [[1_000_001, 1], [1_000, 4]] as const) {
    const before = kept(disk).length
    for (let i = 0; i < 6; i++) {
      disk.put(`${ROOT}/specs/${size}.log`, 'x'.repeat(size + i))
      await call(w, disk, () => undefined)
    }
    expect([size, kept(disk).length - before]).toEqual([size, copies + (size < 1_000_000 ? 1 : 0)])
  }
})

test('what the user changes while a call goes on in the background is named, and can be taken', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  const server = await w.before()
  disk.at.now += 60_000
  disk.put(`${ROOT}/specs/a.md`, "the user's")
  disk.rm(`${ROOT}/specs/api/b.md`)
  const first = await call(w, disk, () => undefined)
  expect([first.changes, first.open.unclear.sort(), disk.get(`${ROOT}/specs/a.md`)]).toEqual([[], ['specs/a.md', 'specs/api/b.md'], "the user's"])
  // They save it once more, and say that it is theirs.
  disk.put(`${ROOT}/specs/a.md`, "the user's, better")
  expect((await w.take()).sort()).toEqual(['specs/a.md', 'specs/api/b.md'])
  expect(await w.take()).toEqual([])
  expect((await call(w, disk, () => undefined)).open.unclear).toEqual([])
  expect(await w.after(server)).toEqual([])
  await call(w, disk, () => disk.rm(`${ROOT}/specs`))
  expect([disk.get(`${ROOT}/specs/a.md`), disk.get(`${ROOT}/specs/api/b.md`)]).toEqual(["the user's, better", undefined])
  // What a call is changing just then is not theirs, also where they had an edit before.
  const now = await w.before()
  disk.put(`${ROOT}/specs/a.md`, 'damage')
  expect([await w.take(), said(await w.after(now))]).toEqual([[], ['specs/a.md changed']])

  // Not taken: it is put back when the other call ends.
  const other = await w.before()
  disk.put(`${ROOT}/keys.json`, 'unclear')
  expect((await call(w, disk, () => undefined)).open.unclear).toEqual(['keys.json'])
  expect([said(await w.after(other)), disk.get(`${ROOT}/keys.json`)]).toEqual([['keys.json changed'], '{"k":1}'])
})

test('an edit that a call writes over while another one is open can be taken back', async () => {
  for (const act of [(d: Memory) => d.put(A, 'damage'), (d: Memory) => d.rm(A)]) {
    const { disk, session } = world()
    const [one, two] = [session('one'), session('two')]
    await call(one, disk, () => undefined)
    const long = await two.before()
    disk.put(A, 'an edit')
    await call(one, disk, () => act(disk))
    await two.after(long)
    expect(disk.get(A)).toBe('the truth')
    expect(said(await one.keep())).toEqual([expect.stringContaining('specs/a.md')])
    expect(disk.get(A)).toBe('an edit')
  }
  // The call has written the approved text there: then the edit is in changed/ all the same.
  const { disk, session } = world()
  const [one, two] = [session('one'), session('two')]
  await call(one, disk, () => undefined)
  const time = (await disk.stat(A))!.mtimeMs
  await two.before()
  disk.put(A, 'an edit')
  const { changes } = await call(one, disk, () => disk.put(A, 'the truth', time))
  expect([changes.length, kept(disk)]).toEqual([1, ['an edit']])
})

test('a call counts as running as long as its session lives, and a sleep of the computer ends none', async () => {
  const { disk, session } = world()
  const [one, two] = [session('one'), session('two')]
  await call(one, disk, () => undefined)
  await one.before()
  disk.at.now += 100_000 // no beat for a while
  disk.put(A, 'damage or an edit')
  const other = await call(two, disk, () => undefined)
  expect([other.open.repaired, other.open.learned, other.open.unclear]).toEqual([[], [], ['specs/a.md']])
  disk.at.now += 3_600_000
  const own = await call(one, disk, () => undefined)
  expect([own.open.repaired, own.open.learned, own.open.unclear]).toEqual([[], [], ['specs/a.md']])
})

test('what cannot be kept or removed is not lost, and the user hears of it', async () => {
  const cases: [string, (d: Memory) => void, string, string][] = [
    ['a change that cannot be read', d => (d.put(A, 'precious work'), d.secret.add(A)), A, 'precious work'],
    ['a new file that a program holds open', d => (d.put(`${ROOT}/specs/n.md`, 'n'), d.held.add(`${ROOT}/specs/n.md`)), `${ROOT}/specs/n.md`, 'n'],
    ['a link that cannot be removed', d => (d.rm(`${ROOT}/keys.json`), d.link(`${ROOT}/keys.json`, 'D:/other'), d.held.add(`${ROOT}/keys.json`)), 'D:/other', 'other'],
  ]
  for (const [name, act, path, stands] of cases) {
    const { disk, session } = world({ ...FILES, 'D:/other': 'other' })
    const w = session('one')
    await call(w, disk, () => undefined)
    const told = await call(w, disk, () => act(disk)).then(({ changes }) => changes.some(c => c.failed), () => true)
    expect([name, told, disk.get(path)]).toEqual([name, true, stands])
  }
})

test('the times of learning and of putting back are listed', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  disk.put(A, 'an edit')
  await call(w, disk, () => undefined)
  await call(w, disk, () => disk.put(A, 'damage'))
  expect((await w.history()).map(h => [h.how, said(h.changes)])).toEqual([['put back', ['specs/a.md changed']], ['learned', ['specs/a.md changed']]])
})

test('a call that could not be looked at: what it did is damage, not an edit of the user', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  // No room on the disk for the marker of the call.
  const write = disk.write
  const isFull = async (): Promise<boolean> => {
    throw new Error('ENOSPC')
  }
  disk.write = isFull
  await expect(w.before()).rejects.toThrow('ENOSPC')
  disk.put(`${ROOT}/specs/a.md`, 'damage')
  disk.write = write
  const next = await call(w, disk, () => undefined)
  expect([said(next.open.repaired), next.open.learned, disk.get(`${ROOT}/specs/a.md`)]).toEqual([['specs/a.md changed'], [], 'the truth'])
  // and the same when the look after it fails
  const open = await w.before()
  disk.put(`${ROOT}/specs/a.md`, 'damage')
  disk.write = isFull
  await expect(w.after(open)).rejects.toThrow('ENOSPC')
  disk.write = write
  expect(said((await call(w, disk, () => undefined)).open.repaired)).toEqual(['specs/a.md changed'])
  // once it is repaired, the user's edits count again
  disk.put(`${ROOT}/specs/a.md`, 'an edit')
  expect((await call(w, disk, () => undefined)).open.learned).toEqual(['specs/a.md'])
})

test('a session that reads the truth while another one writes it waits for the whole of it', async () => {
  const { disk, session } = world()
  const [one, two] = [session('one'), session('two')]
  await call(one, disk, () => undefined)
  const whole = disk.get(`${STATE}/truth.json`)!
  // Half of it stands there; a write with a condition waits until all does.
  disk.put(`${STATE}/truth.json`, whole.slice(0, 40))
  const write = disk.write
  disk.write = async (path, text, ifVersion) => {
    if (path.endsWith('truth.json') && disk.get(path) === whole.slice(0, 40)) disk.put(path, whole)
    return write(path, text, ifVersion)
  }
  const { open, changes } = await call(two, disk, () => disk.put(`${ROOT}/specs/a.md`, 'damage'))
  expect([open.learned, said(changes), disk.get(`${ROOT}/specs/a.md`)]).toEqual([[], ['specs/a.md changed'], 'the truth'])
  // and in the middle of a call
  const next = await call(two, disk, () => {
    disk.put(`${ROOT}/specs/a.md`, 'damage')
    disk.put(`${STATE}/truth.json`, whole.slice(0, 40))
  })
  expect([said(next.changes), disk.get(`${ROOT}/specs/a.md`)]).toEqual([['specs/a.md changed'], 'the truth'])
})

test('a marker does not come back when its call ends in the middle of a beat', async () => {
  const { disk, session } = world()
  const w = session('one')
  const open = await w.before()
  const stat = disk.stat
  disk.stat = async path => {
    const s = await stat(path)
    if (path !== open.mark) return s
    disk.stat = stat
    await w.after(open)
    return s
  }
  await w.beat()
  await w.end()
  expect(Object.keys(disk.all(`${STATE}/open`))).toEqual([])
})

// ------------------------------------------- races that chance hardly ever finds

test('what another session puts back between the look and the repair is not a new version', async () => {
  const { disk, session } = world()
  const [one, two] = [session('one'), session('two')]
  await call(one, disk, () => undefined)
  await two.before()
  const time = (await disk.stat(A))!.mtimeMs
  const open = await one.before()
  disk.at.now += 1000
  disk.put(A, 'THE TRUTH') // of the same size
  const bytes = disk.bytes
  disk.bytes = async (path, from) => {
    disk.bytes = bytes
    disk.put(A, 'the truth', time)
    return bytes(path, from)
  }
  await one.after(open)
  // Nobody has edited it, so nobody is asked about an edit.
  expect((await call(two, disk, () => undefined)).open.unclear).toEqual([])
})

test('a changed file that disappears before it is kept is put back all the same', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  const copy = disk.copy
  disk.copy = async (from, to) => {
    if (from === A) disk.rm(A)
    return copy(from, to)
  }
  const { changes } = await call(w, disk, () => disk.put(A, 'damage'))
  expect([said(changes), disk.get(A)]).toEqual([['specs/a.md changed'], 'the truth'])
})

test('what could not be put back is settled when somebody else has put it back', async () => {
  const { disk, session } = world()
  const w = session('one')
  await call(w, disk, () => undefined)
  const time = (await disk.stat(A))!.mtimeMs
  disk.held.add(A)
  expect(said((await call(w, disk, () => disk.put(A, 'damage'))).changes)[0]).toContain('FAILED')
  disk.held.clear()
  disk.put(A, 'the truth', time)
  await call(w, disk, () => undefined)
  disk.put(A, 'an edit')
  expect([(await call(w, disk, () => undefined)).open.learned, disk.get(A)]).toEqual([['specs/a.md'], 'an edit'])
})

// A session that has found an edit of the user is held up just before it writes the
// truth. Another one has a call meanwhile that damages the file, and lets the first go
// on at `when`.
async function late(when: (op: 'move' | 'write', from: string, to: string) => boolean) {
  const { disk } = world()
  const of = (d: any, name: string) => makeWatch({ disk: d, steps, root: ROOT, folder: STATE, zones: [{ path: 'specs', line: 1 }], isWindows: true, session: name, now: async () => disk.at.now })
  await call(of(disk, 'zero'), disk, () => undefined)
  disk.at.now += 1000
  disk.put(A, 'an edit')
  const time = (await disk.stat(A))!.mtimeMs
  let go = () => {}
  let isThere = () => {}
  const gate = new Promise<void>(done => void (go = done))
  const reached = new Promise<void>(done => void (isThere = done))
  const slow = { ...disk, write: async (path: string, text: string, v?: number) => {
    if (path.endsWith('truth.json')) {
      isThere()
      await gate
    }
    return disk.write(path, text, v)
  } }
  const one = of(slow, 'one')
  const first = one.before()
  await reached
  const pass = async (op: 'move' | 'write', from: string, to: string) => {
    if (!when(op, from, to)) return
    go()
    await first
  }
  const second = of({ ...disk, move: async (from: string, to: string) => (await pass('move', from, to), disk.move(from, to)), write: async (path: string, text: string, v?: number) => (await pass('write', '', path), disk.write(path, text, v)) }, 'two')
  const { changes } = await call(second, disk, () => disk.put(A, 'damage'))
  const stands = disk.get(A)
  await one.after(await first)
  await Promise.all([one.end(), second.end()])
  return { disk, changes, stands, time, next: of(disk, 'three') }
}

test('another session learns an edit while the old version is put back: the edit stands', async () => {
  const { changes, stands } = await late((op, _, to) => op === 'move' && to === A)
  expect([said(changes), stands]).toEqual([['specs/a.md changed'], 'an edit'])
})

test('another session learns an edit after the old version was put back: the edit is protected', async () => {
  const { disk, stands, time, next } = await late((op, _, to) => op === 'write' && to.endsWith('what.json'))
  expect(stands).toBe('the truth')
  disk.put(A, 'an edit', time) // the user puts it there again
  await call(next, disk, () => undefined)
  await call(next, disk, () => disk.put(A, 'damage'))
  expect(disk.get(A)).toBe('an edit')
})

test('a link that is there again after another call has put the file back', async () => {
  const other = 'D:/shared/keys.json'
  const { disk, session } = world({ ...FILES, [other]: 'the other keys' })
  const [one, two] = [session('one'), session('two')]
  await call(one, disk, () => undefined)
  const link = () => (disk.rm(`${ROOT}/keys.json`), disk.link(`${ROOT}/keys.json`, other))
  const first = await one.before()
  link()
  const second = await two.before() // the link stands there
  await one.after(first)
  link()
  expect(said(await two.after(second))).toEqual(['keys.json deleted'])
  expect([disk.get(`${ROOT}/keys.json`), disk.get(other)]).toEqual(['{"k":1}', 'the other keys'])
})

test('what fails because another session is at the same files is done at once all the same', async () => {
  const { disk, session } = world()
  const [one, two] = [session('one'), session('two')]
  await call(one, disk, () => undefined)
  const first = await one.before()
  disk.rm(`${ROOT}/specs/api`)
  const second = await two.before()
  disk.put(`${ROOT}/specs/api`, 'a file') // no folder can be made there now
  const write = disk.write
  disk.write = async (path, text, v) => {
    if (path.endsWith('what.json')) {
      disk.write = write
      await two.after(second)
    }
    return write(path, text, v)
  }
  const changes = await one.after(first)
  expect([said(changes), disk.get(`${ROOT}/specs/api/b.md`), disk.get(`${ROOT}/specs/api/c.md`)]).toEqual([['specs/api/b.md deleted', 'specs/api/c.md deleted'], 'b', 'c'])
  expect((await call(one, disk, () => undefined)).open.repaired).toEqual([])
})

test('what one session could not put back is not forgotten by the repair of another one', async () => {
  const { disk, session } = world()
  const [one, two] = [session('one'), session('two')]
  await call(one, disk, () => undefined)
  const first = await one.before()
  const second = await two.before()
  disk.at.now += 1000
  const write = disk.write
  disk.write = async (path, text, v) => {
    if (path.endsWith('what.json')) {
      disk.write = write
      disk.put(A, 'damage') // since the other one has looked
      disk.held.add(A)
      await one.after(first)
    }
    return write(path, text, v)
  }
  disk.put(`${ROOT}/keys.json`, 'damage')
  await two.after(second)
  disk.held.clear()
  await call(session('three'), disk, () => undefined)
  expect([disk.get(A), disk.get(`${ROOT}/keys.json`)]).toEqual(['the truth', '{"k":1}'])
})
