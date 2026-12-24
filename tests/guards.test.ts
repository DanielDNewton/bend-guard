// Where the rules hold, and what happens to the list of the approved ones.
import { expect, test } from 'claude-code/testing'

import { type Guard, makeGuards } from '../hooks/guards.ts'
import policy from '../hooks/policy.mjs'
import { approvedText, slugOf } from '../hooks/rules.ts'
import type { Line, Project } from '../hooks/types.ts'
import { blank } from '../hooks/wall.ts'
import { memory } from './lib/disk.ts'

const OWN = 'C:/Users/ann/.claude/bend-guard'
const APP = 'C:/Users/ann/app'
const TREE = 'D:/trees/app two'
const lines: Line[] = [{ line: 1, text: 'a', rules: [{ kind: 'NoChange', path: 'specs' }, { kind: 'NoReadOrChange', path: '.env' }] }]
const project = (root: string, more: Partial<Project> = {}): Project => ({ root, lines, rulesHash: '', mode: 'on', approvedAt: '2030-01-01T00:00:00Z', ...more })

function world(approved: readonly Project[], files: Record<string, string> = {}) {
  const disk = memory({ [`${OWN}/approved.json`]: approvedText(approved), [`${APP}/specs/a.md`]: 'a', ...files })
  const guards = () => makeGuards({ disk, steps: policy['Repair.steps'], own: OWN, home: 'C:/Users/ann', isWindows: true, id: 'one', now: async () => disk.at.now, git: async () => undefined })
  return { disk, guards }
}
const roots = (all: readonly Guard[]) => all.map(g => g.root)

test('a project counts in its folder and below, and nowhere else', async () => {
  const g = world([project(APP), project(`${APP}/packages/x`)]).guards()
  expect(roots(await g.at([APP]))).toEqual([APP])
  expect(roots(await g.at(['c:/users/ANN/app/src/deep']))).toEqual([APP])
  // One that is approved in a folder of another one holds together with it.
  expect(roots(await g.at([`${APP}/packages/x/src`]))).toEqual([`${APP}/packages/x`, APP])
  expect(roots(await g.at(['C:/Users/ann/apple', 'C:/', 'D:/']))).toEqual([])
  expect((await g.at([APP]))[0]).toBe((await g.at([`${APP}/src`]))[0])
})

test('in a worktree the rules hold there and in the project', async () => {
  const link = (name: string) => `gitdir: C:\\Users\\Ann\\app\\.git\\worktrees\\${name}\n`
  const { guards } = world([project(APP)], {
    [`${APP}/.git/worktrees/two/gitdir`]: `${TREE}/.git\n`,
    [`${TREE}/.git`]: link('two'),
    [`${APP}/.claude/worktrees/three/.git`]: 'gitdir: ../../../.git/worktrees/three\n',
    'D:/trees/sub/.git': 'gitdir: C:/Users/ann/other/.git/modules/sub\n',
    'D:/trees/strange/.git': 'gitdir: C:/Users/ann/other/.git/worktrees/strange\n',
  })
  const g = guards()
  expect(roots(await g.at([`${TREE}/src/deep`]))).toEqual([APP, TREE])
  expect(roots(await g.at([APP, `${APP}/.claude/worktrees/three/src`]))).toEqual([APP, `${APP}/.claude/worktrees/three`])
  expect(roots(await g.at(['D:/trees/sub/x', 'D:/trees/strange', 'D:/trees']))).toEqual([])
  const [, tree] = await g.at([TREE])
  expect([tree!.around.root, tree!.secrets]).toEqual([TREE, [`${TREE}/.env`]])
  // Each has its own state.
  await tree!.watch.after(await tree!.watch.before())
})

test('a project that was approved in one work tree of a bare repository holds in the others', async () => {
  const { guards } = world([project('D:/shop/main/app')], {
    'D:/shop/shop.git/worktrees/main/gitdir': 'D:/shop/main/.git\n',
    'D:/shop/shop.git/worktrees/fix/gitdir': '../../../fix/.git\n',
    'D:/shop/main/.git': 'gitdir: D:/shop/shop.git/worktrees/main\n',
    'D:/shop/fix/.git': 'gitdir: ../shop.git/worktrees/fix\n',
  })
  const g = guards()
  expect(roots(await g.at(['D:/shop/fix/app/src']))).toEqual(['D:/shop/main/app', 'D:/shop/fix/app'])
  expect(roots(await g.at(['D:/shop/fix']))).toEqual([])
  expect(roots(await g.at(['D:/shop/main/app'], 'rm -r ../../fix/app/specs'))).toEqual(['D:/shop/main/app'])
  expect(roots(await g.at(['D:/shop/main'], 'cd ../fix/app && ls'))).toEqual([])
})

test('a worktree that a command names is watched too', async () => {
  const { disk, guards } = world([project(APP)], { [`${TREE}/.git`]: `gitdir: ${APP}/.git/worktrees/two\n`, [`${APP}/.git/worktrees/two/gitdir`]: `${TREE}/.git\n` })
  const g = guards()
  expect(roots(await g.at([APP], 'cd "../../trees/app two" && node x.js'))).toEqual([APP, TREE])
  expect(roots(await g.at([APP], 'git -C "D:/trees/app two" clean -fd'))).toEqual([APP, TREE])
  expect(roots(await g.at([APP], 'rm "../../trees/app two/specs/a.md"'))).toEqual([APP, TREE])
  for (const command of ['', 'cd ../other && ls', 'echo app']) expect([command, roots(await g.at([APP], command))]).toEqual([command, [APP]])
  // One that was made since, in a folder that a call has named before.
  expect(roots(await g.at([APP, 'D:/three']))).toEqual([APP])
  disk.put(`${APP}/.git/worktrees/three/gitdir`, 'D:/three/.git\n')
  disk.put('D:/three/.git', `gitdir: ${APP}/.git/worktrees/three\n`)
  expect(roots(await g.at([APP], 'cd /d/three; ls'))).toEqual([APP, 'D:/three'])
  expect(roots(await g.at(['D:/three']))).toEqual([APP, 'D:/three'])
})

test('the whole disk as project', async () => {
  const own = '/root/.claude/bend-guard'
  const disk = memory({ [`${own}/approved.json`]: approvedText([project('/')]), '/specs/a.md': 'the truth', '/.env': 'TOKEN=Zk93xQ7bLm2RtY8uPw4N', '/.env.example': 'TOKEN=' }, false)
  const g = makeGuards({ disk, steps: policy['Repair.steps'], own, home: '/root', isWindows: false, id: 'one', now: async () => disk.at.now, git: async () => undefined })
  const [all] = await g.at(['/srv'])
  await g.readSecrets(all!)
  expect(blank('it is Zk93xQ7bLm2RtY8uPw4N', all!.known)).toBe('it is [.env: not for Claude]')
  await all!.watch.after(await all!.watch.before())
  const open = await all!.watch.before()
  disk.at.now += 1000
  disk.put('/specs/a.md', 'damage')
  expect([(await all!.watch.after(open)).map(c => c.path), disk.get('/specs/a.md')]).toEqual([['specs/a.md'], 'the truth'])
})

test('a project below the top of its repository, and one above it', async () => {
  const { guards } = world([project(`${APP}/packages/x`), project('C:/Users/ann/all')], { [`${APP}/.git/worktrees/two/gitdir`]: `${TREE}/.git\n`, [`${TREE}/.git`]: `gitdir: ${APP}/.git/worktrees/two\n`, 'D:/trees/z/.git': 'gitdir: C:/Users/ann/all/repo/.git/worktrees/z\n' })
  const g = guards()
  expect(roots(await g.at([`${TREE}/packages/x/src`]))).toEqual([`${APP}/packages/x`, `${TREE}/packages/x`])
  expect(roots(await g.at([TREE, 'D:/trees/z']))).toEqual([])
})

test('an approval in another session counts at the next call, and an unchanged project goes on as it is', async () => {
  const { disk, guards } = world([project(APP)])
  const g = guards()
  const [app] = await g.at([APP])
  disk.put(`${OWN}/approved.json`, approvedText([project(APP), project('D:/new')]))
  expect(roots(await g.at([APP, 'D:/new']))).toEqual([APP, 'D:/new'])
  expect((await g.at([APP]))[0]).toBe(app)
  disk.put(`${OWN}/approved.json`, approvedText([project(APP, { mode: 'off' })]))
  const [off] = await g.at([APP])
  expect([off!.isOn, off === app]).toEqual([false, false])
})

test('what anything else makes of the list is put back', async () => {
  for (const act of ['', '{}', approvedText([project(APP)]).replace('"on"', '"off"'), undefined]) {
    const { disk, guards } = world([project(APP)])
    const g = guards()
    await g.at([APP])
    if (act === undefined) disk.rm(OWN)
    else disk.put(`${OWN}/approved.json`, act)
    expect([act, await g.refresh(), await g.refresh()]).toEqual([act, true, false])
    expect([act, disk.get(`${OWN}/approved.json`), g.fault(), (await g.at([APP]))[0]?.isOn]).toEqual([act, approvedText([project(APP)]), '', true])
  }
  // Nobody knows a good one: it is said, and nothing is in force.
  const { disk, guards } = world([project(APP)])
  disk.put(`${OWN}/approved.json`, '{"version":2,"projects":{}}')
  const g = guards()
  expect([await g.at([APP]), g.fault()]).toEqual([[], expect.stringContaining('another version')])
  // No list at all is no fault.
  disk.rm(OWN)
  expect([await g.at([APP]), g.fault()]).toEqual([[], ''])
})

test('a list that another session is writing is not taken for a broken one', async () => {
  const { disk, guards } = world([project(APP)])
  const g = guards()
  await g.at([APP])
  const next = approvedText([project(APP), project('D:/new')])
  disk.put(`${OWN}/approved.json`, next.slice(0, 30))
  const write = disk.write
  disk.write = async (path, text, ifVersion) => {
    if (disk.get(path) === next.slice(0, 30)) disk.put(path, next)
    return write(path, text, ifVersion)
  }
  expect([await g.refresh(), roots(await g.at(['D:/new'])), disk.get(`${OWN}/approved.json`)]).toEqual([false, ['D:/new'], next])
})

test('what may not be read is learned again as soon as it changes', async () => {
  const { disk, guards } = world([project(APP)])
  const g = guards()
  const [app] = await g.at([APP])
  await g.readSecrets(app!)
  const [one, two] = ['zq8Kx7Lw2Pf9Rt4Vn6Bm3Hd5Js', 'pW3nT8vB5xK1rM7gD2hF9jL4sQ']
  expect(blank(`${one} ${two}`, app!.known)).toBe(`${one} ${two}`)
  disk.put(`${APP}/.env`, `KEY=${one}\n`)
  await g.readSecrets(app!)
  expect(blank(`${one} ${two}`, app!.known)).toBe(`[.env: not for Claude] ${two}`)
  disk.at.now += 5
  disk.put(`${APP}/.env`, `KEY=${two}\n`)
  await g.readSecrets(app!)
  expect(blank(two, app!.known)).toBe('[.env: not for Claude]')
})

test('an example of a secret file is public, unless it is under a no-read rule itself', async () => {
  const text = Array.from({ length: 12 }, (_, i) => `SETTING_NUMBER_${i}=a-default-value-that-is-long-${i}`).join('\n')
  for (const [secret, example, isPublic] of [
    ['.env', '.env.example', true],
    ['.env.local', '.env.example', true],
    ['apps/web/.env', '.env.example', true],
    ['config/settings.toml', 'config/settings.sample.toml', true],
    ['.env', 'docs/.env.example', false], // somewhere else
    ['.env', 'counterexample.md', false],
    ['secrets', 'secrets/example.txt', false],
  ] as const) {
    const lines = [{ line: 1, text: 'a', rules: [{ kind: 'NoReadOrChange' as const, path: secret }] }]
    const { guards } = world([project(APP, { lines })], { [`${APP}/${secret}${secret === 'secrets' ? '/keys.txt' : ''}`]: `${text}\nKEY=zq8Kx7Lw2Pf9Rt4Vn6Bm3Hd5Js\n`, [`${APP}/${example}`]: `${text}\nKEY=\n` })
    const g = guards()
    const [app] = await g.at([APP])
    await g.readSecrets(app!)
    expect([secret, example, blank(text, app!.known) === text]).toEqual([secret, example, isPublic])
    expect(blank('KEY=zq8Kx7Lw2Pf9Rt4Vn6Bm3Hd5Js', app!.known)).toMatch(/^KEY=\[.*: not for Claude\]$/)
  }
})

test('a link among the files that may not be read is followed, and one that cannot be read is named', async () => {
  const { disk, guards } = world([project(APP, { lines: [{ line: 1, text: 'a', rules: [{ kind: 'NoReadOrChange', path: 'secrets' }] }] })])
  const key = 'zq8Kx7Lw2Pf9Rt4Vn6Bm3Hd5Js'
  disk.put('D:/vault/key.txt', key)
  disk.link(`${APP}/secrets/key.txt`, 'D:/vault/key.txt')
  disk.link(`${APP}/secrets/circle`, `${APP}/secrets`)
  disk.put(`${APP}/secrets/closed.txt`, 'x')
  disk.secret.add(`${APP}/secrets/closed.txt`)
  const g = guards()
  const [app] = await g.at([APP])
  await g.readSecrets(app!)
  expect(blank(key, app!.known)).toMatch(/^\[secrets\/.*key.txt: not for Claude\]$/)
  expect(app!.unread).toContain('secrets/closed.txt')
})

test('all watches of a session say that their calls are running', async () => {
  const { disk, guards } = world([project(APP)])
  const [one, two] = [guards(), guards()]
  const [a] = await one.at([APP])
  await a!.watch.after(await a!.watch.before())
  const open = await a!.watch.before()
  for (let i = 0; i < 10; i++) {
    disk.at.now += 30_000
    one.beat()
    await a!.watch.end() // until it is written
  }
  disk.put(`${APP}/specs/a.md`, 'damage')
  const [b] = await two.at([APP])
  const other = await b!.watch.before()
  expect([other.repaired, other.learned]).toEqual([[], []])
  await b!.watch.after(other)
  expect((await a!.watch.after(open)).map(c => c.path)).toEqual(['specs/a.md'])
})

test('copies of worktrees that are gone, and what was replaced or left a month ago, are removed', async () => {
  const [app, gone, tree] = [APP, 'D:/trees/gone', TREE].map(r => `${OWN}/kept/${slugOf(r)}`)
  const { disk, guards } = world([project(APP), project('E:/unplugged')], { [`${TREE}/.git`]: 'x' })
  const [old, late] = ['2025-01-01T10-00-00-000Z-one', new Date(disk.at.now - 86_400_000).toISOString().replace(/[:.]/g, '-')]
  for (const f of [app, gone, tree, `${OWN}/kept/${slugOf('E:/unplugged')}`]) disk.put(`${f}/files/1-2/specs/a.md`, 'a')
  for (const t of [old, late]) disk.put(`${app}/changed/${t}/specs/a.md`, t)
  const [used, left, young] = [40, 41, 2].map(days => `${(disk.at.now - days * 86_400_000).toString(36)}-one-1`)
  for (const name of [used, left, young]) disk.put(`${tree}/files/${name}/specs/b.md`, `${name}`)
  // Versions that were replaced by newer ones: they lie among the copies as long as what.json names them.
  const [now, then] = [`files/${used}/specs/now.md`, `files/${used}/specs/then.md`]
  for (const [t, copy, name] of [[old, then, left], [late, now, `${left}0`]] as const) {
    for (const c of [copy, `files/${name}/specs/c.md`]) disk.put(`${tree}/${c}`, c === copy ? `${copy}` : 'c')
    disk.put(`${tree}/changed/${t}/what.json`, JSON.stringify({ how: 'learned', changes: [{ path: 'x', copy }, { path: 'y', copy: `files/${name}/specs/c.md` }, { path: 'z', copy: `files/${used}/specs/b.md` }, { path: 'w' }] }))
  }
  disk.put(`${tree}/open/x.json`, 'open')
  for (const name of ['x', 'y']) disk.put(`${tree}/about/${name}.json`, `about ${name}`)
  disk.put(`${tree}/truth.json`, JSON.stringify({ files: [['specs/b.md', '1-2', used]], owed: [], gone: [], links: [] }))
  // What a link among the copies leads to is not ours.
  disk.put('D:/precious/x', 'x')
  disk.link(`${gone}/files/1-2/specs/ext`, 'D:/precious')
  const g = guards()
  await g.at([APP])
  await g.tidy()
  expect(disk.get('D:/precious/x')).toBe('x')
  expect(Object.values(disk.all(`${OWN}/kept`)).filter(t => t !== '<dir>' && !t.startsWith('{'))).toEqual(['a', 'a', late, used, young, now, 'c', 'open', 'about x'])
  expect(disk.get(`${gone}/files/1-2/specs/a.md`)).toBeUndefined()
})
