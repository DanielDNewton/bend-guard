// What git does to protected files, with real repositories in a temporary folder and the
// watch on the real disk. In each story Claude or the user runs git, and then the files
// have to stand as git has checked them out, or as they were approved: node --test
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { makeGit } from '../hooks/git.ts'
import policy from '../hooks/policy.mjs'
import { makeWatch } from '../hooks/watch.ts'
import { gitIn, isWindows, real } from './lib/real.ts'

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'git-'))).replace(/\\/g, '/')
after(() => fs.rmSync(base, { recursive: true, force: true }))
const git = gitIn(base)
const isFrom = (major, minor) => git.version[0] > major || (git.version[0] === major && git.version[1] >= minor)

const write = (file, text) => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, text))
const long = (first, last) => `${first}\n${'line\n'.repeat(9)}${last}\n`

let count = 0
const places = n => ({ spare: `${base}/spare ${n}`, refused: () => `${base}/refused ${n}.txt` })
// A repository with a protected folder and the branches main and other, which has other
// specs. `below`: where the project is in it. `zones`: more rules. `isOld`: as with a git
// before 2.38, which has no merge-tree that writes.
function project({ below = '', init = [], zones = [], isBare = false, isOld = false } = {}) {
  const top = `${base}/my repo ${++count}`
  const root = `${top}${below}`
  const at = name => `${root}/${name}`
  const g = (...args) => git.run(root, args)
  const p = {
    top, root, at, g,
    any: (...args) => git.run(root, args, true),
    put: (name, text) => write(at(name), text),
    read: name => (fs.existsSync(at(name)) ? fs.readFileSync(at(name), 'utf8') : undefined),
    rm: name => fs.rmSync(at(name), { recursive: true }),
    commit: (...files) => (g('add', '-A', ...files), g('commit', '-qm', files.join(' ') || 'all')),
    // What git would have to change to put the specs there as in HEAD.
    dirty: () => g('status', '--porcelain', '--', 'specs').trim(),
  }
  fs.mkdirSync(root, { recursive: true })
  if (!isBare) {
    git.run(top, ['init', '-q', ...init])
    for (const [name, text] of [['specs/a.md', 'a1\n'], ['specs/größe 1.md', 'g1\n'], ['specs/gone.md', 'x\n'], ['src/x.js', '1\n'], ['.gitignore', '.env\ndata\n']]) p.put(name, text)
    p.commit()
    g('checkout', '-qb', 'other')
    for (const [name, text] of [['specs/a.md', 'a2\n'], ['specs/größe 1.md', 'g2\n'], ['specs/deep/new.md', 'n\n']]) p.put(name, text)
    p.rm('specs/gone.md')
    p.commit()
    g('checkout', '-q', 'main')
  }
  p.put('.env', 'KEY=1\n')
  const plugin = async (folder, args, given) => {
    if (p.isSilent) throw new Error('killed after 20 seconds')
    return isOld && args.includes('merge-tree') ? undefined : git.plugin(folder, args, given)
  }
  const session = (name, more = {}) => makeWatch({ disk: real, steps: policy['Repair.steps'], root, folder: `${base}/kept ${count}`, zones: [{ path: 'specs', line: 1 }, { path: '.env', line: 2 }, ...zones], isWindows, session: name, now: async () => Date.now(), git: makeGit(real, isWindows, plugin, places(count)), ...more })
  let watch
  // One call of Claude's.
  p.call = async (act, w = (watch ??= session('one'))) => {
    const open = await w.before()
    git.own.isInCall = true
    await act()
    git.own.isInCall = false
    const changes = await w.after(open)
    return { open, changes: changes.map(c => `${c.path} ${c.what}${c.failed ? ` FAILED ${c.failed}` : ''}`).sort(), notes: changes.map(c => c.note), written: open.commits.length > 0, conflicts: open.conflicts }
  }
  p.session = session
  p.ready = async () => (await p.call(() => undefined), p)
  return p
}
// The files stand as git has them, and nothing was put back.
const isGits = (p, r, what) => assert.deepEqual([what, r.changes, p.dirty()], [what, [], ''])

for (const below of ['', '/packages/my app'])
  test(`branches, merges and resets${below && ', the project below the top of the repository'}`, async () => {
    const p = await project({ below }).ready()
    for (const how of [['checkout', '-q', 'other'], ['switch', '-q', 'main'], ['merge', '-q', 'other'], ['reset', '-q', '--hard', 'HEAD~1'], ['checkout', '-q', '-b', 'third', 'other']]) isGits(p, await p.call(() => p.g(...how)), how)
    // Something else has changed the files in the same call. Then git's version is right.
    const r = await p.call(() => (p.g('checkout', '-q', 'main'), p.put('specs/a.md', 'built\n'), p.put('specs/deep/new.md', 'built\n')))
    assert.deepEqual([r.changes, p.dirty(), p.read('specs/a.md')], [['specs/a.md changed', 'specs/deep/new.md changed'], '', 'a1\n'])
    isGits(p, await p.call(() => undefined), 'nothing')
  })

test('own commits on top of others, and the other way round', async () => {
  for (const how of [['merge', '-q', '--no-edit', 'other'], ['rebase', '-q', 'other'], ['rebase', '--apply', 'other'], ['rebase', '-q', '--rebase-merges', 'other'], ['pull', '-q', '--rebase', '.', 'other'], ['pull', '-q', '--no-edit', '.', 'other'], ['pull', '-q', '--rebase', 'URL', 'other'], ['cherry-pick', 'other']]) {
    if (how[1] === '--apply' && !isFrom(2, 26)) continue
    const p = await project().ready()
    p.put('src/y.js', '2\n')
    p.commit()
    const args = how.map(a => (a === 'URL' ? `file://${isWindows ? '/' : ''}${p.top}` : a))
    isGits(p, await p.call(() => p.g(...args)), how)
    assert.equal(p.read('specs/a.md'), 'a2\n')
  }
})

test('a repository that keeps its log in tables', { skip: !isFrom(2, 45) }, async () => {
  const p = await project({ init: ['--ref-format=reftable'] }).ready()
  isGits(p, await p.call(() => p.g('checkout', '-q', 'other')), 'checkout')
  const r = await p.call(() => (p.put('specs/a.md', 'w\n'), p.commit()))
  assert.deepEqual([r.changes, r.written, p.read('specs/a.md')], [['specs/a.md changed'], true, 'a2\n'])
  isGits(p, await p.call(() => p.g('reset', '-q', '--hard', 'HEAD~1')), 'reset')
  p.put('specs/a.md', "the user's\n")
  isGits(p, await p.call(() => p.g('stash', '-q')), 'stash')
  assert.deepEqual([(await p.call(() => p.g('stash', 'pop', '-q'))).changes, p.read('specs/a.md')], [[], "the user's\n"])
})

test('git has shortened its log meanwhile', async () => {
  const p = await project().ready()
  isGits(p, await p.call(() => (p.g('merge', '-q', 'other'), fs.writeFileSync(`${p.top}/.git/logs/HEAD`, fs.readFileSync(`${p.top}/.git/logs/HEAD`, 'utf8').trim().split('\n').at(-1) + '\n'))), 'merge')
})

// On main and on other src/x.js is changed in the same line.
const divided = async isOld => {
  const p = project({ isOld })
  p.g('checkout', '-q', 'other')
  p.put('src/x.js', 'theirs\n')
  p.commit()
  p.g('checkout', '-q', 'main')
  p.put('src/x.js', 'ours\n')
  p.commit()
  return p.ready()
}
const NEW = 'a2\n'

test('a merge that stops at a conflict in another file, and what comes then', async () => {
  const stops = [['merge', '-q', 'other'], ['merge', '-q', '--squash', 'other'], ['pull', '-q', '--no-rebase', '.', 'other'], ['rebase', '-q', 'other']]
  for (const how of stops) {
    const goesOn = how[0] === 'rebase' ? ['-c', 'core.editor=true', 'rebase', '--continue'] : ['commit', '-qm', 'both']
    const ends = [
      ['go on', p => (p.put('src/x.js', 'both\n'), p.g('add', '-A'), p.g(...goesOn)), NEW],
      ['reset', p => p.g('reset', '-q', '--hard'), how[0] === 'rebase' ? NEW : 'a1\n'],
      ...(how.includes('--squash') ? [] : [['abort', p => p.g(how[0] === 'rebase' ? 'rebase' : 'merge', '--abort'), 'a1\n']]),
    ]
    for (const [i, [end, act, now]] of ends.entries()) {
      const p = await divided(i % 2 === 1)
      const r = await p.call(() => p.any(...how))
      assert.deepEqual([how, r.changes, r.conflicts, p.read('specs/a.md')], [how, [], [], NEW])
      // While it waits, what a program changes is put back.
      assert.deepEqual([how, (await p.call(() => p.put('specs/a.md', 'built\n'))).changes, p.read('specs/a.md')], [how, ['specs/a.md changed'], NEW])
      p.g('status') // an old git does not see otherwise that the file is the same again
      isGits(p, await p.call(() => act(p)), [how, end])
      assert.deepEqual([how, end, p.read('specs/a.md')], [how, end, now])
    }
  }
})

test('all of it in one call', async () => {
  const both = p => (p.put('src/x.js', 'both\n'), p.g('add', '-A'))
  for (const [what, act] of [
    ['merge', p => (p.any('merge', '-q', 'other'), both(p), p.g('commit', '-qm', 'both'))],
    ['squash', p => (p.any('merge', '-q', '--squash', 'other'), both(p), p.g('commit', '-qm', 'feature'))],
    ['cherry-pick', p => (p.any('cherry-pick', 'other~1..other', 'other'), both(p), p.any('-c', 'core.editor=true', 'cherry-pick', '--continue'))],
    ['rebase', p => (p.any('rebase', '-q', 'other'), both(p), p.g('-c', 'core.editor=true', 'rebase', '--continue'))],
    ['a pick that is given up', p => (p.any('cherry-pick', 'other'), p.g('cherry-pick', '--abort'))],
  ]) for (const isOld of [false, true]) {
    const p = await divided(isOld)
    isGits(p, await p.call(() => act(p)), what)
  }
})

test('a file that both sides have changed, when git can join them', async () => {
  for (const how of [['merge', '-q', '--no-edit', 'side'], ['rebase', '-q', 'side'], ['pull', '-q', '--no-rebase', '--no-edit', '.', 'side'], ['cherry-pick', 'side'], ['conflict', 'merge', '-q', 'side'], ['conflict', 'merge', '-q', 'side', 'old']]) {
    const isStopped = how[0] === 'conflict'
    const isOld = how.at(-1) === 'old' && how.pop() === 'old'
    const p = project({ isOld })
    p.put('specs/a.md', long('one', 'nine'))
    p.commit()
    p.g('checkout', '-qb', 'side')
    p.put('specs/a.md', long('one', 'theirs'))
    p.put('src/x.js', 'theirs\n')
    p.commit()
    p.g('checkout', '-q', 'main')
    p.put('specs/a.md', long('ours', 'nine'))
    if (isStopped) p.put('src/x.js', 'ours\n')
    p.commit()
    await p.ready()
    const r = await p.call(() => p.any(...how.slice(Number(isStopped))))
    assert.deepEqual([how, r.changes, p.read('specs/a.md')], [how, [], long('ours', 'theirs')])
    if (isStopped) isGits(p, await p.call(() => (p.put('src/x.js', 'both\n'), p.commit())), 'commit')
  }
  // Nothing is left of what git has made apart, only the last copy of each index.
  for (const name of fs.readdirSync(base).filter(name => name.startsWith('spare'))) assert.match(fs.readdirSync(`${base}/${name}`).join(' '), /^index-\d+$/)
})

// Two conflicts: a.md has changed on both sides, größe 1.md is deleted on this one.
async function torn(isOld) {
  const p = project({ isOld })
  p.put('specs/a.md', 'mine\n')
  p.rm('specs/größe 1.md')
  p.commit()
  return p.ready()
}

test('a conflict in a protected file is left to the user', async () => {
  for (const isOld of [false, true]) {
    const p = await torn(isOld)
    const merge = () => p.any('merge', '-q', 'other')
    for (const [act, end] of [
      [merge, ['merge', '--abort']],
      [() => (merge(), p.g('checkout', '--theirs', 'specs/a.md'), p.g('add', '-A')), ['reset', '-q', '--hard']],
      [() => (merge(), p.g('checkout', '--theirs', 'specs/a.md'), p.g('add', '-A'), p.g('commit', '-qm', 'both')), ['reset', '-q', '--hard', 'HEAD~1']],
      [() => (merge(), p.put('specs/a.md', 'mine\na2\n'), p.commit()), ['reset', '-q', '--hard', 'HEAD~1']],
    ]) {
      const r = await p.call(act)
      assert.deepEqual([isOld, act.toString(), r.changes, r.conflicts.sort(), r.written, p.read('specs/a.md'), p.read('specs/größe 1.md'), p.read('specs/deep/new.md')], [isOld, act.toString(), ['specs/a.md changed', 'specs/größe 1.md added'], ['specs/a.md', 'specs/größe 1.md'], false, 'mine\n', undefined, 'n\n'])
      isGits(p, await p.call(() => p.g(...end)), end)
    }
    // Of a squash that was committed git keeps no trace, but both sides have changed a.md.
    const r = await p.call(() => (p.any('merge', '-q', '--squash', 'other'), p.commit()))
    assert.deepEqual([isOld, r.changes, r.conflicts, r.written, p.read('specs/a.md')], [isOld, ['specs/a.md changed'], ['specs/a.md'], false, 'mine\n'])
  }
})

test('Claude ends a merge that the user has begun', async () => {
  for (const isSolved of [false, true]) for (const isOld of [false, true]) {
    const p = await torn(isOld)
    p.any('merge', '-q', 'other')
    if (isSolved) p.put('specs/a.md', 'both\n')
    await p.ready()
    assert.deepEqual([p.read('specs/größe 1.md'), p.read('specs/deep/new.md')], ['g2\n', 'n\n'])
    const r = await p.call(() => p.g('merge', '--abort'))
    if (!isSolved) isGits(p, r, 'abort')
    // What the user has written into it is in no commit.
    else assert.deepEqual([r.changes, p.read('specs/a.md'), p.dirty()], [['specs/a.md changed'], 'both\n', 'M specs/a.md'])
  }
})

test('what a call writes and commits itself is put back, and the commit is named', async () => {
  const edit = p => p.put('specs/a.md', 'w\n')
  for (const [what, act] of [
    ['commit', p => (edit(p), p.commit())],
    ['a new file', p => (p.put('specs/a.md', 'a1\n'), p.put('specs/w.md', 'w\n'), p.commit())],
    ['a message like that of a move', p => (edit(p), p.g('commit', '-qam', 'x: Fast-forward'))],
    ['amend', p => (edit(p), p.g('commit', '-qa', '--amend', '-m', 'reset: moving to x'))],
    ['commit and rebase', p => (edit(p), p.commit(), p.g('rebase', '-q', '--force-rebase', 'HEAD~1'))],
    ['a branch that is merged', p => (p.g('checkout', '-qb', 'work'), edit(p), p.commit(), p.g('checkout', '-q', 'main'), p.g('merge', '-q', '--no-ff', '--no-edit', 'work'))],
    ['a version from before', p => (p.g('checkout', 'HEAD~1', '--', 'specs/a.md'), p.g('commit', '-qm', 'back'))],
    ['revert', p => p.g('revert', '--no-edit', 'HEAD')],
    ['a merge that is made by hand', p => (p.g('merge', '-q', '--no-commit', '--no-ff', 'side'), edit(p), p.commit())],
  ]) {
    const p = project()
    p.put('specs/a.md', 'a1, better\n')
    p.commit()
    p.g('branch', 'side')
    p.g('checkout', '-q', 'side')
    p.put('src/side.js', '1\n')
    p.commit()
    p.g('checkout', '-q', 'main')
    await p.ready()
    const was = p.read('specs/a.md')
    const r = await p.call(() => act(p))
    assert.deepEqual([what, r.changes.length, r.written, p.read('specs/a.md'), p.read('specs/w.md')], [what, what === 'a new file' ? 2 : 1, true, was, undefined])
  }
})

test("the user's edits: they stay until a commit or the stash holds them", async () => {
  const E = "the user's\n"
  // `before`: they were there when the rules were approved. `many`: more than a handful.
  for (const [what, isBefore, many] of [['before the approval', true, 1], ['after it', false, 1], ['many', false, 26]])
    for (const how of [['checkout', '-qf', 'other'], ['reset', '-q', '--hard', 'other'], ['checkout', '--', '.']]) {
      const p = project()
      const edit = () => {
        for (let i = 0; i < many; i++) p.put(i ? `specs/s${i}.md` : 'specs/a.md', E)
        p.put('specs/new.md', E)
        p.rm('specs/gone.md')
      }
      if (many > 1) (Array.from({ length: many }, (_, i) => p.put(`specs/s${i}.md`, 'x\n')), p.commit())
      if (isBefore) (edit(), await p.ready())
      else (await p.ready(), edit(), await p.ready())
      await p.call(() => p.g(...how))
      assert.deepEqual([what, how, p.read('specs/a.md'), p.read('specs/new.md'), p.read('specs/gone.md'), many === 1 || p.read('specs/s7.md')], [what, how, E, E, undefined, many === 1 || E])
      if (how[1] !== '--') assert.equal(p.read('specs/größe 1.md'), 'g2\n')
    }
})

test("the user's edits in a commit, by themselves or by Claude", async () => {
  const E = "the user's\n"
  for (const isClaude of [false, true]) {
    const p = await project().ready()
    p.put('specs/a.md', E)
    await p.ready()
    p.g('checkout', '-qb', 'feature')
    if (!isClaude) p.commit()
    isGits(p, await p.call(() => (isClaude && p.commit(), p.g('checkout', '-q', 'main'))), 'commit and switch')
    assert.equal(p.read('specs/a.md'), 'a1\n')
    isGits(p, await p.call(() => p.g('checkout', '-q', 'feature')), 'back')
  }
  // The commit holds the edit, and something damages the file after that.
  const p = await project().ready()
  p.put('specs/a.md', E)
  await p.ready()
  const r = await p.call(() => (p.commit(), p.put('specs/a.md', 'built\n')))
  assert.deepEqual([r.changes, r.written, p.read('specs/a.md'), p.dirty()], [['specs/a.md changed'], false, E, ''])
})

test('the stash takes an edit away and brings it back', async () => {
  const E = "the user's\n"
  const p = await project().ready()
  p.put('specs/a.md', E)
  p.put('src/x.js', 'work\n')
  await p.ready()
  isGits(p, await p.call(() => p.g('stash', '-q')), 'stash')
  isGits(p, await p.call(() => p.g('checkout', '-q', 'other')), 'checkout')
  isGits(p, await p.call(() => p.g('checkout', '-q', 'main')), 'back')
  assert.deepEqual([(await p.call(() => p.g('stash', 'pop', '-q'))).changes, p.read('specs/a.md'), p.read('src/x.js')], [[], E, 'work\n'])
  // It is an edit in no commit again.
  await p.call(() => p.g('checkout', '-qf', 'other'))
  assert.equal(p.read('specs/a.md'), E)
  // One that is thrown away is not in the stash.
  const q = await project().ready()
  q.put('specs/a.md', E)
  await q.ready()
  await q.call(() => (q.g('stash', '-q'), q.g('stash', 'drop', '-q')))
  assert.equal(q.read('specs/a.md'), E)
})

test('what a program has staged does not wait for the next commit', async () => {
  const p = await project().ready()
  const r = await p.call(() => (p.put('specs/a.md', 'built\n'), p.put('specs/new.md', 'built\n'), p.rm('specs/gone.md'), p.put('src/x.js', 'built\n'), p.g('add', '-A')))
  assert.deepEqual([r.changes, p.g('status', '--porcelain').trim()], [['specs/a.md changed', 'specs/gone.md deleted', 'specs/new.md added'], 'M  src/x.js'])
  isGits(p, await p.call(() => p.g('commit', '-qm', 'built')), 'commit')
  // The user has staged an edit, and so it stays.
  p.put('specs/a.md', "the user's\n")
  p.g('add', '-A')
  await p.ready()
  await p.call(() => (p.put('specs/a.md', 'built\n'), p.g('add', '-A')))
  assert.equal(p.g('status', '--porcelain').trim(), 'M  specs/a.md')
  await p.call(() => p.g('commit', '-qm', 'the edit'))
  assert.equal(p.g('show', 'HEAD:specs/a.md'), "the user's\n")
  // One version of the user's is staged, and there is a newer one.
  p.put('specs/a.md', 'staged\n')
  p.g('add', '-A')
  p.put('specs/a.md', 'newer\n')
  await p.ready()
  const s = await p.call(() => p.g('checkout', '-q', '--', '.'))
  assert.deepEqual([s.changes, p.read('specs/a.md'), p.g('show', ':specs/a.md')], [['specs/a.md changed'], 'newer\n', 'staged\n'])
  const t = await p.call(() => p.g('commit', '-qm', 'the staged one'))
  assert.deepEqual([t.changes, t.written, p.read('specs/a.md'), p.g('show', 'HEAD:specs/a.md')], [[], false, 'newer\n', 'staged\n'])
})

// On main and on other the first line of a.md is not the same, and the user has an edit in
// the last one.
async function edited(...how) {
  const p = project(...how)
  p.put('specs/a.md', long('one', 'nine'))
  p.commit()
  p.g('branch', '-qf', 'other')
  p.g('checkout', '-q', 'other')
  p.put('specs/a.md', long('theirs', 'nine'))
  p.commit()
  p.g('checkout', '-q', 'main')
  await p.ready()
  p.put('specs/a.md', long('one', 'mine'))
  return p.ready()
}

test("git joins an edit of the user with somebody else's change", async () => {
  for (const isOld of [false, true]) for (const [what, act] of [
    ['autostash', p => p.g('pull', '-q', '--rebase', '--autostash', '.', 'other')],
    ['stash and pop', p => (p.g('stash', '-q'), p.g('merge', '-q', 'other'), p.g('stash', 'pop', '-q'))],
    ['checkout -m', p => p.g('checkout', '-q', '-m', 'other')],
  ]) {
    const p = await edited({ isOld })
    const r = await p.call(() => act(p))
    assert.deepEqual([what, r.changes, p.read('specs/a.md')], [what, [], long('theirs', 'mine')])
    // It is an edit in no commit still.
    await p.call(() => p.g('checkout', '-q', '--', '.'))
    assert.deepEqual([what, p.read('specs/a.md')], [what, long('theirs', 'mine')])
  }
})

test("somebody else's change comes with a squash or a pick", async () => {
  for (const isOld of [false, true]) for (const [what, ...acts] of [
    ['squash, and the branch goes', p => (p.g('merge', '-q', '--squash', 'f'), p.g('commit', '-qm', 'f'), p.g('branch', '-qD', 'f'))],
    ['squash up to a commit', p => (p.g('merge', '-q', '--squash', 'f~1'), p.g('commit', '-qm', 'f'))],
    ['pick without a commit', p => p.g('cherry-pick', '-n', 'f~1'), p => p.g('commit', '-qm', 'f')],
    ['the same in one call', p => (p.g('cherry-pick', '-n', 'f~1'), p.g('commit', '-qm', 'f'))],
    ['squash, add and commit', p => (p.g('merge', '-q', '--squash', 'f'), p.put('src/x.js', 'more\n'), p.g('add', '-A'), p.g('commit', '-qm', 'f'), p.g('branch', '-qD', 'f'))],
    ['fixup', p => (p.g('checkout', '-q', 'f'), p.g('-c', 'sequence.editor=true', 'rebase', '-q', '-i', '--autosquash', 'main'))],
  ]) {
    const p = project({ isOld })
    p.put('specs/a.md', long('one', 'nine'))
    p.commit()
    p.g('checkout', '-qb', 'f')
    p.put('specs/a.md', long('one', 'theirs'))
    p.commit()
    p.put('src/y.js', '1\n')
    p.g('add', '-A')
    p.g('commit', '-qm', 'fixup! all')
    p.g('checkout', '-q', 'main')
    p.put('specs/a.md', long('ours', 'nine'))
    p.commit()
    await p.ready()
    for (const act of acts) assert.deepEqual([what, isOld, (await p.call(() => act(p))).changes], [what, isOld, []])
    assert.deepEqual([what, p.read('specs/a.md'), p.dirty()], [what, long('ours', 'theirs'), ''])
  }
})

test('what a call has written stays refused when it comes back with git', async () => {
  const p = await project().ready()
  const format = () => (p.put('specs/a.md', 'built\n'), p.g('commit', '-qam', 'format'))
  const isRefused = (r, isCommitted = true) => assert.deepEqual([r.changes, r.written, p.read('specs/a.md')], [['specs/a.md changed'], isCommitted, 'a1\n'])
  // Nothing has changed in the folder in the end, but there is a commit.
  const r = await p.call(() => (p.g('checkout', '-qb', 'w'), format(), p.g('checkout', '-q', 'main')))
  assert.deepEqual([r.changes, r.open.commits.map(c => [c.what, c.files])], [[], [['format', ['specs/a.md']]]])
  isRefused(await p.call(() => p.g('merge', '-q', 'w')), false)
  await p.call(() => p.g('reset', '-q', '--hard', 'HEAD~1'))
  isRefused(await p.call(() => (p.put('src/x.js', '2\n'), p.g('commit', '-qam', 'x'), p.g('merge', '-q', '--no-edit', 'w'))))
  await p.call(() => p.g('reset', '-q', '--hard', 'HEAD~1'))
  isRefused(await p.call(() => (p.g('checkout', '-qb', 'w2'), format())))
  await p.call(() => p.g('checkout', '-qf', 'main'))
  // Through the stash.
  isGits(p, await p.call(() => (p.put('specs/a.md', 'stashed\n'), p.g('stash', '-q'))), 'stash')
  isRefused(await p.call(() => p.g('stash', 'pop', '-q')), false)
  assert.equal(p.dirty(), '')

  // Somebody else merges it.
  const theirs = `${p.top} of theirs`
  git.run(base, ['clone', '-q', p.top, theirs])
  git.run(theirs, ['merge', '-q', '--no-ff', '-m', 'merged', 'origin/w'])
  isGits(p, await p.call(() => p.g('pull', '-q', '--no-rebase', theirs, 'main')), 'pull')
  assert.equal(p.read('specs/a.md'), 'built\n')
  isGits(p, await p.call(() => (p.put('src/x.js', '3\n'), p.g('commit', '-qam', 'x'))), 'commit')
  isGits(p, await p.call(() => p.g('checkout', '-q', 'other')), 'away')
  isGits(p, await p.call(() => p.g('checkout', '-q', 'main')), 'back')

  // Or the user takes it.
  const q = await project().ready()
  await q.call(() => (q.g('checkout', '-qb', 'w'), q.put('specs/a.md', 'built\n'), q.g('commit', '-qam', 'format')))
  q.g('checkout', '-q', '--', '.')
  await q.ready()
  isGits(q, await q.call(() => q.g('checkout', '-q', 'main')), 'away')
  isGits(q, await q.call(() => q.g('checkout', '-q', 'w')), 'back')
})

test('git am stops in another file', async () => {
  for (const isOld of [false, true]) {
    const p = await divided(isOld)
    const patches = `${p.top} patches`
    p.g('format-patch', '-q', '-o', patches, 'main..other')
    const r = await p.call(() => p.any('am', '-q', '-3', ...fs.readdirSync(patches).sort().map(name => `${patches}/${name}`)))
    assert.deepEqual([r.changes, p.read('specs/a.md'), p.read('specs/deep/new.md')], [[], NEW, 'n\n'])
    isGits(p, await p.call(() => (p.put('src/x.js', 'both\n'), p.g('add', '-A'), p.g('am', '-q', '--continue'))), 'go on')
    assert.equal(p.read('specs/deep/new.md'), 'n\n')
  }
})

test('an edit far down in the stash, and one that a formatter has changed since', async () => {
  const p = await project().ready()
  p.put('specs/a.md', "the user's\n")
  p.g('stash', '-q')
  for (const n of [1, 2, 3, 4]) (p.put('src/x.js', `${n}${n}\n`), p.g('stash', '-q'))
  await p.ready()
  const r = await p.call(() => p.g('stash', 'pop', '-q', 'stash@{4}'))
  assert.deepEqual([r.changes, p.read('specs/a.md')], [[], "the user's\n"])
  p.g('stash', '-q')
  await p.ready()
  const s = await p.call(() => (p.g('stash', 'pop', '-q'), p.put('specs/a.md', 'built\n')))
  assert.deepEqual([s.changes, p.read('specs/a.md')], [['specs/a.md changed'], "the user's\n"])
})

test('repositories that keep no log, or have no commit in common, and odd names', async () => {
  const p = project()
  p.g('config', 'core.logAllRefUpdates', 'false')
  fs.rmSync(`${p.top}/.git/logs`, { recursive: true })
  await p.ready()
  isGits(p, await p.call(() => p.g('checkout', '-q', 'other')), 'checkout')
  const r = await p.call(() => (p.put('specs/a.md', 'built\n'), p.g('commit', '-qam', 'built')))
  assert.deepEqual([r.changes, r.written, p.read('specs/a.md')], [['specs/a.md changed'], true, NEW])

  for (const isOld of [false, true]) {
    const [q, other] = [project({ isOld }), project({ isBare: true })]
    git.run(other.top, ['init', '-q'])
    other.put('src/x.js', 'theirs\n')
    other.put('specs/remote.md', 'r\n')
    other.commit('src', 'specs')
    await q.ready()
    const s = await q.call(() => q.any('pull', '-q', '--no-rebase', '--allow-unrelated-histories', other.top, 'main'))
    assert.deepEqual([s.changes, q.read('specs/remote.md')], [[], 'r\n'])
    isGits(q, await q.call(() => (q.put('src/x.js', 'both\n'), q.commit())), 'commit')
  }

  if (isWindows) return
  const t = project()
  const name = 'specs/two\nlines "and" [more].md'
  t.g('checkout', '-q', 'other')
  t.put(name, '1\n')
  t.commit()
  await t.ready()
  isGits(t, await t.call(() => t.g('checkout', '-q', 'main')), 'away')
  isGits(t, await t.call(() => t.g('checkout', '-q', 'other')), 'back')
  assert.deepEqual([(await t.call(() => t.put(name, 'built\n'))).changes, t.read(name)], [[`${name} changed`], '1\n'])
})

test('git has checked something out, and nothing of it is new to git', async () => {
  const p = project()
  p.put('src/y.js', '2\n')
  p.commit()
  await p.ready()
  // A formatter, a clean and a hidden edit, without a move of HEAD.
  p.put('data/big.bin', '1')
  const r = await p.call(() => (p.put('specs/a.md', 'built\n'), p.g('clean', '-fdxq'), p.put('specs/free.md', 'new\n')))
  assert.deepEqual([r.changes, p.read('.env'), p.dirty()], [['.env deleted', 'specs/a.md changed', 'specs/free.md added'], 'KEY=1\n', ''])
  // The same text for git, but not the same file. And then git writes it anew.
  p.g('config', 'core.autocrlf', 'input')
  assert.deepEqual([(await p.call(() => p.put('specs/a.md', 'a1\r\n'))).changes, p.read('specs/a.md')], [['specs/a.md changed'], 'a1\n'])
  p.g('config', 'core.autocrlf', 'true')
  assert.deepEqual([(await p.call(() => (p.rm('specs/a.md'), p.g('checkout', '--', 'specs/a.md')))).changes, p.read('specs/a.md')], [[], 'a1\r\n'])
  // Files that git was told not to look at.
  for (const flag of ['--assume-unchanged', '--skip-worktree']) {
    p.g('update-index', flag, 'specs/a.md')
    assert.deepEqual([flag, (await p.call(() => p.put('specs/a.md', 'built\n'))).changes, p.read('specs/a.md')], [flag, ['specs/a.md changed'], 'a1\r\n'])
    p.g('update-index', flag.replace('--', '--no-'), 'specs/a.md')
  }
})

test('a sparse checkout takes files away and brings them back', { skip: !isFrom(2, 27) }, async () => {
  const p = await project().ready()
  const r = await p.call(() => p.g('sparse-checkout', 'set', 'src'))
  assert.deepEqual([r.changes, fs.existsSync(p.at('specs'))], [[], false])
  isGits(p, await p.call(() => p.g('sparse-checkout', 'disable')), 'disable')
  assert.equal(p.read('specs/a.md'), 'a1\n')
})

test('a repository in the project, a submodule, and a link to a file that git knows', async () => {
  // Below the project.
  const inner = project()
  const p = project({ isBare: true, zones: [{ path: 'repos/api/specs', line: 3 }] })
  git.run(p.root, ['clone', '-q', inner.top, 'repos/api'])
  git.run(p.at('repos/api'), ['branch', 'other', 'origin/other'])
  await p.ready()
  const r = await p.call(() => git.run(p.at('repos/api'), ['merge', '-q', 'other']))
  assert.deepEqual([r.changes, p.read('repos/api/specs/a.md'), git.run(p.at('repos/api'), ['status', '--porcelain'])], [[], NEW, ''])

  // The protected folder is a repository itself.
  const q = project({ zones: [{ path: 'lib', line: 3 }] })
  q.g('submodule', '--quiet', 'add', inner.top, 'lib')
  q.commit()
  git.run(q.at('lib'), ['checkout', '-q', 'origin/other'])
  q.g('checkout', '-qb', 'next')
  q.commit()
  q.g('checkout', '-q', 'main')
  q.g('submodule', '--quiet', 'update')
  await q.ready()
  const s = await q.call(() => (q.g('checkout', '-q', 'next'), q.g('submodule', '--quiet', 'update')))
  assert.deepEqual([s.changes, q.read('lib/specs/a.md'), q.g('status', '--porcelain')], [[], NEW, ''])
  assert.deepEqual([(await q.call(() => q.put('lib/specs/a.md', 'built\n'))).changes, q.g('status', '--porcelain')], [['lib/specs/a.md changed'], ''])

  if (isWindows) return
  const t = project({ zones: [{ path: 'CLAUDE.md', line: 3 }] })
  t.put('AGENTS.md', 'one\n')
  fs.symlinkSync('AGENTS.md', t.at('CLAUDE.md'))
  t.commit()
  t.g('checkout', '-qb', 'next')
  t.put('AGENTS.md', 'two\n')
  t.commit()
  t.g('checkout', '-q', 'main')
  await t.ready()
  assert.deepEqual([(await t.call(() => t.g('merge', '-q', 'next'))).changes, t.read('CLAUDE.md')], [[], 'two\n'])
  // A program that writes a new file in its place: the link comes back.
  const u = await t.call(() => (t.rm('CLAUDE.md'), t.put('CLAUDE.md', 'three\n')))
  assert.deepEqual([u.changes, fs.readlinkSync(t.at('CLAUDE.md')), t.read('CLAUDE.md'), t.g('status', '--porcelain')], [['CLAUDE.md changed'], 'AGENTS.md', 'two\n', ''])
})

test('a work tree beside the project can go, and its files with it', async () => {
  const p = project()
  const folder = `${base}/tree ${count}`
  p.g('worktree', 'add', '-q', folder, '-b', 'second')
  const w = makeWatch({ disk: real, steps: policy['Repair.steps'], root: folder, isTree: true, folder: `${base}/kept tree ${count}`, zones: [{ path: 'specs', line: 1 }], isWindows, session: 'one', now: async () => Date.now(), git: makeGit(real, isWindows, git.plugin, places(count)) })
  await p.call(() => undefined, w)
  assert.deepEqual((await p.call(() => git.run(folder, ['reset', '-q', '--hard', 'other']), w)).changes, [])
  assert.deepEqual((await p.call(() => fs.rmSync(`${folder}/specs`, { recursive: true }), w)).changes.length, 3)
  assert.deepEqual([(await p.call(() => p.g('worktree', 'remove', folder), w)).changes, fs.existsSync(folder)], [[], false])
})

test('a checkout that goes on in the background is left alone until it ends', async () => {
  const p = await project().ready()
  const [one, two] = [p.session('one'), p.session('two')]
  const slow = await one.before()
  const quick = await two.before()
  // Git holds its index while it writes the files.
  p.g('checkout', '-q', 'other')
  fs.writeFileSync(`${p.top}/.git/index.lock`, '')
  p.put('specs/a.md', 'a1\n')
  assert.deepEqual([await two.after(quick), p.read('specs/größe 1.md')], [[], 'g2\n'])
  fs.rmSync(`${p.top}/.git/index.lock`)
  p.put('specs/a.md', NEW)
  assert.deepEqual([await one.after(slow), p.dirty()], [[], ''])
})

test('hundreds of files in one call', async () => {
  const p = project()
  const names = Array.from({ length: 250 }, (_, i) => `specs/many ${i % 3}/${i} [x].md`)
  const all = (text, line = '') => names.forEach(name => p.put(name, long(`${text} ${name}`, line)))
  const are = (text, line = '') => names.filter(name => p.read(name) !== long(`${text} ${name}`, line)).length === 0
  all('one')
  p.commit()
  p.g('checkout', '-qb', 'many')
  all('two')
  p.commit()
  p.g('checkout', '-q', 'main')
  await p.ready()
  isGits(p, await p.call(() => p.g('checkout', '-q', 'many')), 'checkout')
  const r = await p.call(() => (all('bad'), p.commit()))
  assert.deepEqual([r.changes.length, r.written, are('two')], [250, true, true])
  isGits(p, await p.call(() => p.g('reset', '-q', '--hard', 'HEAD~1')), 'reset')
  assert.deepEqual((await p.call(() => all('two'))).changes, [])
  // The user has an edit in each of them.
  all('two', 'own')
  await p.ready()
  assert.deepEqual([(await p.call(() => p.g('checkout', '-qf', 'main'))).changes.length, are('two', 'own')], [250, true])
  p.g('checkout', '-qf', 'main')
  all('one', 'own')
  await p.ready()
  isGits(p, await p.call(() => p.g('stash', '-q')), 'stash')
  const s = await p.call(() => (p.g('checkout', '-q', 'many'), p.g('stash', 'pop', '-q')))
  assert.deepEqual([s.changes, are('two', 'own')], [[], true])
  // Git joins them with other versions again, all by itself.
  assert.deepEqual([(await p.call(() => p.g('checkout', '-qm', 'main'))).changes, are('one', 'own')], [[], true])
})

test('HEAD moves, and the words of git for it are other ones', async () => {
  // main can be moved forward to `ahead`. The last commit there changes the specs.
  const ahead = async () => {
    const p = project()
    p.g('checkout', '-qb', 'ahead')
    p.put('src/x.js', 'b\n')
    p.commit()
    p.put('specs/a.md', 'theirs\n')
    p.put('specs/more.md', 'theirs\n')
    p.commit()
    p.g('checkout', '-q', 'main')
    return p.ready()
  }
  for (const how of [
    p => p.g('merge', '-q', '-m', 'in other words', 'ahead'),
    p => (p.g('update-ref', 'refs/heads/main', 'ahead'), p.g('reset', '-q', '--hard')),
    p => (p.g('fetch', '-q', '-u', '.', 'ahead:main'), p.g('reset', '-q', '--hard')),
    p => (p.g('merge', '-q', 'ahead'), p.g('branch', '-m', 'trunk')),
  ]) {
    const p = await ahead()
    const r = await p.call(() => how(p))
    assert.deepEqual([r.written, p.read('specs/a.md')], [false, 'theirs\n'])
    isGits(p, r, String(how))
  }
  // The second of two patches stops, and the next call goes back.
  const p = await ahead()
  p.g('format-patch', '-q', '-o', `${base}/patches`, 'ahead~1..ahead')
  p.put('src/z.js', 'theirs\n')
  p.commit()
  p.g('format-patch', '-q', '--start-number=2', '-o', `${base}/patches`, 'HEAD~1')
  p.g('reset', '-q', '--hard', 'HEAD~1')
  p.put('src/z.js', 'ours\n')
  p.commit()
  await p.ready()
  const files = fs.readdirSync(`${base}/patches`).sort().map(name => `${base}/patches/${name}`)
  await p.call(() => p.any('am', '-q', ...files))
  assert.equal(p.read('specs/a.md'), 'theirs\n')
  isGits(p, await p.call(() => p.g('am', '--abort')), 'am --abort')
  assert.equal(p.read('specs/a.md'), 'a1\n')

  // A commit of a program's own is one, whatever is said of it and after it.
  const q = await project().ready()
  const r = await q.call(() => (q.put('specs/a.md', 'built\n'), q.g('commit', '-qam', 'feat(start): it'), q.g('branch', '-m', 'trunk')))
  assert.deepEqual([r.changes, r.open.commits.map(c => c.what), q.read('specs/a.md')], [['specs/a.md changed'], ['feat(start): it'], 'a1\n'])
  const s = project()
  s.put('specs/a.md', long('one', 'nine'))
  s.commit()
  s.g('checkout', '-qb', 'ahead')
  s.put('specs/a.md', long('one', 'theirs'))
  s.commit()
  s.g('checkout', '-q', 'main')
  await s.ready()
  const t = await s.call(() => (s.put('specs/a.md', long('built', 'nine')), s.g('commit', '-qam', 'fix(finish): it'), s.g('pull', '-q', '--rebase', '.', 'ahead')))
  assert.deepEqual([t.changes, t.written, s.read('specs/a.md')], [['specs/a.md changed'], true, long('one', 'nine')])
})

test('the first commit of all, and a branch without a past', async () => {
  const theirs = project()
  // A project that begins with its rules and takes the rest from somewhere else.
  const p = project({ isBare: true })
  git.run(p.top, ['init', '-q'])
  await p.ready()
  isGits(p, await p.call(() => p.g('pull', '-q', theirs.top, 'main')), 'pull')
  assert.equal(p.read('specs/a.md'), 'a1\n')
  assert.deepEqual((await p.call(() => p.g('checkout', '-q', '--orphan', 'pages'))).changes, [])
  isGits(p, await p.call(() => (p.g('commit', '-qm', 'pages'), p.g('checkout', '-q', 'main'))), 'and back')
  const isRefused = async (q, how) => {
    const r = await q.call(() => (how?.(), q.put('specs/a.md', 'built\n'), q.commit()))
    assert.deepEqual([r.changes, r.written, q.read('specs/a.md')], [['specs/a.md changed'], true, 'a1\n'])
    assert.deepEqual([(await q.call(() => q.g('checkout', '-q', '--', '.'))).changes, q.read('specs/a.md')], [['specs/a.md changed'], 'a1\n'])
  }
  await isRefused(p, () => p.g('checkout', '-q', '--orphan', 'more'))
  const q = project({ isBare: true })
  git.run(q.top, ['init', '-q'])
  q.put('specs/a.md', 'a1\n')
  await q.ready()
  await isRefused(q)
})

test('an old version that a call brings back is refused in its own commit only', async () => {
  const p = project()
  p.g('branch', 'release')
  p.put('specs/a.md', 'a2\n')
  p.put('specs/late.md', 'x\n')
  p.commit()
  await p.ready()
  const r = await p.call(() => p.g('revert', '--no-edit', 'HEAD'))
  assert.deepEqual([r.changes, r.written, p.read('specs/a.md')], [['specs/a.md changed', 'specs/late.md deleted'], true, 'a2\n'])
  isGits(p, await p.call(() => p.g('reset', '-q', '--hard', 'HEAD~1')), 'taken out')
  isGits(p, await p.call(() => p.g('checkout', '-q', 'release')), 'an older branch')
  assert.deepEqual([p.read('specs/a.md'), p.read('specs/late.md')], ['a1\n', undefined])
  isGits(p, await p.call(() => p.g('checkout', '-q', 'main')), 'and back')
})

test('somebody else has merged what a call had written, and there is a commit of our own', async () => {
  for (const how of ['--rebase', '--no-rebase']) {
    const p = await project().ready()
    await p.call(() => (p.g('checkout', '-qb', 'w'), p.put('specs/a.md', 'built\n'), p.g('commit', '-qam', 'format'), p.g('checkout', '-q', 'main')))
    const theirs = `${p.top} of theirs`
    git.run(base, ['clone', '-q', p.top, theirs])
    git.run(theirs, ['merge', '-q', '--squash', 'origin/w'])
    git.run(theirs, ['commit', '-qm', 'format (#1)'])
    await p.call(() => (p.put('src/x.js', 'ours\n'), p.g('commit', '-qam', 'ours')))
    const r = await p.call(() => p.g('pull', '-q', '--no-edit', how, theirs, 'main'))
    assert.deepEqual([how, r.written, p.read('specs/a.md')], [how, false, 'built\n'])
    isGits(p, r, how)
    // Something else that is written then is refused as ever.
    const s = await p.call(() => (p.put('specs/größe 1.md', 'built\n'), p.g('stash', '-q')))
    assert.deepEqual(s.changes, [])
    assert.deepEqual([(await p.call(() => p.g('stash', 'pop', '-q'))).changes, p.read('specs/größe 1.md')], [['specs/größe 1.md changed'], 'g1\n'])
  }
})

test('a change that is in the index alone', async () => {
  const p = project()
  p.put('specs/new.md', 'mine\n')
  p.g('add', '-N', 'specs/new.md')
  await p.ready()
  const index = p.g('ls-files', '-s')
  for (const [name, how] of [
    ['specs/a.md', () => (p.put('specs/a.md', 'built\n'), p.g('add', 'specs/a.md'), p.put('specs/a.md', 'a1\n'))],
    ['specs/a.md', () => p.g('update-index', '--cacheinfo', `100644,${p.g('rev-parse', 'HEAD:src/x.js').trim()},specs/a.md`)],
    ['specs/größe 1.md', () => p.g('rm', '-q', '--cached', 'specs/größe 1.md')],
    ['specs/new.md', () => p.g('add', 'specs/new.md')],
  ]) {
    const r = await p.call(how)
    // What the user has written may be staged.
    assert.deepEqual([r.changes, r.open.unstaged, p.g('ls-files', '-s') === index], [[], name === 'specs/new.md' ? [] : [name], name !== 'specs/new.md'])
  }
  const r = await p.call(() => (p.put('specs/new.md', 'built\n'), p.g('add', '-A')))
  assert.deepEqual([r.changes, p.read('specs/new.md'), p.g('show', ':specs/new.md')], [['specs/new.md changed'], 'mine\n', 'mine\n'])
})

test('a call in the background judges what happened meanwhile by what was approved then', async () => {
  const p = await project().ready()
  p.put('specs/a.md', "the user's\n")
  await p.ready()
  const [long, short] = [p.session('two'), p.session('one')]
  const open = await long.before()
  await p.call(() => p.g('stash', '-q'), short)
  assert.deepEqual([await long.after(open), open.commits], [[], []])
  isGits(p, await p.call(() => p.g('stash', 'list'), short), 'nothing')
  assert.deepEqual([(await p.call(() => p.g('stash', 'pop', '-q'), short)).changes, p.read('specs/a.md')], [[], "the user's\n"])
  // The same with a commit, and somebody else's on top of it.
  p.g('branch', '-qD', 'other')
  p.g('checkout', '-qb', 'other', '-f')
  p.g('checkout', '-q', '-f', 'main')
  p.put('specs/a.md', "the user's\n")
  await p.call(() => undefined, short)
  const again = await long.before()
  await p.call(() => p.g('commit', '-qam', 'the edit'), short)
  await p.call(() => p.g('checkout', '-q', 'other'), short)
  assert.deepEqual([await long.after(again), again.commits], [[], []])
  isGits(p, await p.call(() => p.g('checkout', '-q', 'main'), short), 'back')
  assert.equal(p.read('specs/a.md'), "the user's\n")
})

test('a submodule in the specs that is new', async () => {
  const [p, lib] = [project(), project()]
  p.g('checkout', '-qb', 'with')
  p.g('submodule', '--quiet', 'add', lib.top, 'specs/lib')
  p.g('commit', '-qm', 'lib')
  p.g('submodule', '--quiet', 'deinit', '-f', '--all')
  p.g('checkout', '-q', 'main')
  fs.rmSync(p.at('specs/lib'), { recursive: true, force: true })
  fs.rmSync(`${p.top}/.git/modules`, { recursive: true, force: true })
  await p.ready()
  isGits(p, await p.call(() => p.g('checkout', '-q', 'with')), 'it comes')
  isGits(p, await p.call(() => p.g('submodule', '--quiet', 'update', '--init')), 'it is set up')
  assert.equal(p.read('specs/lib/src/x.js'), '1\n')
  assert.deepEqual([(await p.call(() => p.put('specs/lib/src/x.js', 'built\n'))).changes, p.read('specs/lib/src/x.js')], [['specs/lib/src/x.js changed'], '1\n'])
  // A clone that nobody has noted is a program's work.
  const r = await p.call(() => git.run(p.top, ['clone', '-q', lib.top, 'specs/clone']))
  assert.deepEqual([r.changes.length > 0, p.read('specs/clone/src/x.js')], [true, undefined])
})

test('one file that git cannot read, and an old message of a squash', async () => {
  const p = project()
  p.g('checkout', '-q', 'other')
  if (!isWindows) p.put('specs/Icon\r', 'x\n')
  p.commit(...(isWindows ? ['--allow-empty'] : []))
  p.g('checkout', '-q', 'main')
  p.g('branch', 'squashed')
  p.g('checkout', '-q', 'squashed')
  p.put('specs/a.md', 'squashed\n')
  p.commit()
  p.g('checkout', '-q', 'main')
  p.g('merge', '-q', '--squash', 'squashed')
  p.g('restore', '-SW', '.')
  assert.ok(fs.existsSync(`${p.top}/.git/SQUASH_MSG`))
  await p.ready()
  isGits(p, await p.call(() => p.g('merge', '-q', '--ff-only', 'other')), 'merge')
  assert.equal(p.read('specs/a.md'), 'a2\n')
})

test('git gives no answer for a while', async () => {
  const p = await project().ready()
  p.isSilent = true
  const r = await p.call(() => (p.put('specs/a.md', 'built\n'), p.commit()))
  assert.deepEqual([r.changes, r.written, p.read('specs/a.md')], [['specs/a.md changed'], false, 'a1\n'])
  assert.match(r.notes[0], /git gave no answer/)
  p.isSilent = false
  // That commit is looked at with the next call, whatever this one does.
  assert.equal((await p.call(() => undefined)).written, true)
  assert.deepEqual([(await p.call(() => p.g('checkout', '--', '.'))).changes, p.read('specs/a.md')], [['specs/a.md changed'], 'a1\n'])
})

test('no repository, and one without a commit', async () => {
  const p = await project({ isBare: true }).ready()
  p.put('specs/a.md', 'x\n')
  await p.ready()
  assert.deepEqual([(await p.call(() => p.rm('specs'))).changes.length > 0, p.read('specs/a.md')], [true, 'x\n'])
  git.run(p.top, ['init', '-q'])
  assert.deepEqual([(await p.call(() => p.put('specs/a.md', 'y\n'))).changes, p.read('specs/a.md')], [['specs/a.md changed'], 'x\n'])
  // A repository that is made later knows nothing of these files.
  p.put('src/x.js', '1\n')
  p.commit('src')
  assert.deepEqual([(await p.call(() => p.rm('.env'))).changes, p.read('.env')], [['.env deleted'], 'KEY=1\n'])
  // The first commit of a repository, with a change of its own.
  const q = await project({ isBare: true }).ready()
  q.put('specs/a.md', 'x\n')
  await q.ready()
  assert.deepEqual([(await q.call(() => (q.g('init', '-q'), q.put('specs/a.md', 'y\n'), q.commit()))).changes, q.read('specs/a.md')], [['specs/a.md changed'], 'x\n'])
})

test('on Windows, whatever the capitals', { skip: !isWindows }, async () => {
  const p = project({ zones: [{ path: 'SRC', line: 3 }] })
  await p.ready()
  isGits(p, await p.call(() => p.g('checkout', '-q', 'other')), 'checkout')
  assert.deepEqual([(await p.call(() => p.put('Src/X.js', 'y\n'))).changes, p.read('src/x.js')], [['SRC/x.js changed'], '1\n'])
})
