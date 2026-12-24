// Two copies of one repository, one with bend-guard and one without it. Claude and the
// user run the same git commands in both, in a random order. After each call both have to
// be the same: the commit, what `git status` says, and the protected files. Two things
// may differ, and only for bend-guard's reason: a conflict in a protected file is left to
// the user, and an edit of theirs stays when git was told to throw it away. A history
// ends when Claude commits such a conflict, when it goes elsewhere in the middle of a merge
// within one call, and when nothing tells any more what git had left in the folder: a file
// that a program damages after a `git reset` has taken it out of the index, and one that git
// has deleted and a reset has put into the index again. Then the version from before the
// call comes back. It ends too when Claude picks an old commit without a new one, and a file
// that was deleted since would come back.
//   At the end Claude writes protected files in one call and commits, stashes and moves
// them with git as well, and then goes on with git. Nothing of that may stand there after
// any of these calls, also when git gives bend-guard no answer now and then.
//
//   node tests/git-shuffled.node.test.mjs 1 500      so many of them
//   node tests/git-shuffled.node.test.mjs 71         one, with all its steps
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { makeGit } from '../hooks/git.ts'
import policy from '../hooks/policy.mjs'
import { makeWatch } from '../hooks/watch.ts'
import { inParts } from './lib/parts.mjs'
import { gitIn, isWindows, real } from './lib/real.ts'

const FILES = ['specs/a.md', 'specs/b.md', 'specs/deep/c.md', 'specs/deep/d.md', 'src/x.js', 'src/y.js']
const NEW = ['specs/new.md', 'specs/more/new.md'] // only the user makes these
const BRANCHES = ['main', 'one', 'two']
const isProtected = name => name.startsWith('specs/')

async function history(base, seed, trace) {
  let r = seed * 2654435761
  const random = () => ((r = (Math.imul(r ^ (r >>> 15), 2246822519) + 374761393) | 0) >>> 0) / 2 ** 32
  const upTo = n => Math.floor(random() * n)
  const one = list => list[upTo(list.length)]
  const git = gitIn(base)
  const [guarded, twin] = ['guarded', 'twin'].map(name => `${base}/${seed}/${name}`)
  const story = []
  const told = line => void (story.push(line), trace && console.log(line))

  // The same command in both, with the same dates, so that the commits are the same.
  let at = 0
  const run = (top, args) => {
    const date = `${at} +0000`
    const p = spawnSync('git', ['-C', top, '-c', 'core.editor=true', ...args], { env: { ...process.env, HOME: base, XDG_CONFIG_HOME: base, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }, encoding: 'utf8' })
    return { isDone: p.status === 0, text: p.stdout, error: p.stderr }
  }
  const read = (top, name) => (fs.existsSync(`${top}/${name}`) ? fs.readFileSync(`${top}/${name}`, 'utf8') : undefined)
  const write = (top, name, text) => (text === undefined ? fs.rmSync(`${top}/${name}`, { force: true }) : (fs.mkdirSync(path.dirname(`${top}/${name}`), { recursive: true }), fs.writeFileSync(`${top}/${name}`, text)))
  const namesIn = (top, folder = 'specs') => (fs.existsSync(`${top}/${folder}`) ? fs.readdirSync(`${top}/${folder}`, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => `${e.parentPath.slice(top.length + 1).replaceAll('\\', '/')}/${e.name}`) : [])
  const stateOf = top => ({ head: run(top, ['rev-parse', 'HEAD']).text.trim(), status: run(top, ['status', '--porcelain', '--untracked-files=all']).text })

  // Some of them in a work tree beside the repository, some with the line ends of Windows,
  // and half of them as with a git before 2.38, which has no merge-tree that writes. There
  // bend-guard does not follow a file with a new name, so no two files are alike.
  const [isBeside, isCrlf, isOld] = [seed % 5 === 0, seed % 3 === 0, seed % 2 === 0]

  // One of three lines of a file gets a new word, so two changes can be joined or not.
  let word = 0
  const changed = (name, text, mark = '') => {
    if (text !== undefined && !mark && random() < 0.12) return undefined
    const lines = (text ?? 'top\n\n\n\nmiddle\n\n\n\nend\n'.replace(/\w+/g, line => (isOld ? `${line} of ${name}` : line))).split('\n')
    lines[one([0, 4, 8])] = `${mark}${++word} ${'x'.repeat(upTo(9))}`
    return lines.join('\n')
  }
  const someFile = isAny => one(isAny ? [...FILES, ...NEW] : FILES.filter(f => !isProtected(f)))

  const both = f => [guarded, twin].map(f)
  const commit = (top, isAll) => (run(top, isAll ? ['add', '-A'] : ['add', 'src']), run(top, ['commit', '-qm', `c${word}`]))
  at = Math.floor(Date.now() / 1000) - 1000
  both(top => {
    const main = isBeside ? `${top} main` : top
    fs.mkdirSync(main, { recursive: true })
    run(main, ['init', '-q'])
    if (isCrlf) run(main, ['config', 'core.autocrlf', 'true'])
    if (isBeside) (run(main, ['commit', '-q', '--allow-empty', '-m', 'empty']), run(main, ['checkout', '-q', '--detach']), run(main, ['worktree', 'add', '-q', top, 'main']))
  })
  const texts = FILES.map(name => changed(name))
  both(top => (FILES.forEach((name, i) => write(top, name, texts[i])), commit(top, true)))
  for (const branch of BRANCHES.slice(1)) {
    both(top => run(top, ['checkout', '-qb', branch, 'main']))
    for (let n = 1 + upTo(2); n > 0; n--) {
      const name = someFile(true)
      const text = changed(name, read(twin, name))
      both(top => (write(top, name, text), commit(top, true)))
    }
  }
  both(top => run(top, ['checkout', '-q', 'main']))
  const folder = run(twin, ['rev-parse', '--absolute-git-dir']).text.trim()

  let failing = 0 // how often git does not answer
  const plugin = async (folder, args, more) => {
    if (failing && random() < failing) throw new Error('killed')
    return (failing && random() < failing) || (isOld && args.includes('merge-tree')) ? undefined : git.plugin(folder, args, more)
  }
  const watch = makeWatch({ disk: real, steps: policy['Repair.steps'], root: guarded, folder: `${base}/${seed}/kept`, zones: [{ path: 'specs', line: 1 }], isWindows, session: 'one', now: async () => Date.now(), git: makeGit(real, isWindows, plugin, { spare: `${base}/${seed}/spare`, refused: () => `${base}/${seed}/refused.txt` }) })
  await watch.after(await watch.before())

  const wrong = []
  const end = () => (fs.rmSync(`${base}/${seed}`, { recursive: true, force: true, maxRetries: 3 }), { wrong, story })
  // What both do. Claude changes no protected file by itself and commits none.
  const COMMANDS = [
    [6, () => ['checkout', '-q', one(BRANCHES)]],
    [1, () => ['checkout', '-q', '-f', one(BRANCHES)]],
    [1, () => ['checkout', '-q', '--detach', one(BRANCHES)]],
    [4, () => ['merge', '-q', '--no-edit', one(BRANCHES)]],
    [2, () => ['merge', '-q', '--no-edit', '--no-ff', one(BRANCHES)]],
    [2, () => ['merge', '-q', '--squash', one(BRANCHES)]],
    [1, () => ['merge', '-q', '--no-commit', '--no-ff', one(BRANCHES)]],
    [1, () => ['pull', '-q', '--no-rebase', '--no-edit', '.', one(BRANCHES)]],
    [3, () => ['rebase', '-q', one(BRANCHES)]],
    [2, () => ['cherry-pick', one(BRANCHES)]],
    [2, () => ['cherry-pick', `${one(BRANCHES)}~1`]],
    [1, () => ['cherry-pick', '-n', one(BRANCHES)]],
    [1, () => ['merge', '-q', '--no-edit', '-X', 'theirs', one(BRANCHES)]],
    [1, () => ['checkout', '-q', '-m', one(BRANCHES)]],
    [1, () => ['restore', '--staged', '.']],
    [3, () => [one(['merge', 'rebase', 'cherry-pick']), '--abort']],
    [3, () => [one(['rebase', 'cherry-pick']), '--continue']],
    [1, () => ['rebase', '--skip']],
    [2, () => ['reset', '-q', '--hard', one(['HEAD', 'HEAD~1', ...BRANCHES])]],
    [1, () => ['reset', '-q', one(['HEAD', 'HEAD~1'])]],
    [1, () => ['reset', '-q', '--soft', 'HEAD~1']],
    [2, () => ['stash', '-q', ...one([[], ['-u']])]],
    [2, () => ['stash', one(['pop', 'pop', 'apply', 'drop']), '-q']],
    [1, () => ['checkout', '-q', '--', '.']],
    [1, () => ['clean', '-qfd']],
    [2, () => ['add', '-A']],
    [2, () => ['commit', '-qm', `c${word}`]],
    [1, () => ['commit', '-qam', `c${word}`]],
    [1, () => ['commit', '-q', '--amend', '-m', `c${word}`]],
  ].flatMap(([n, make]) => Array(n).fill(make))
  const edit = isAny => {
    const name = someFile(isAny)
    const text = changed(name, read(twin, name))
    return { line: `${text === undefined ? 'deletes' : 'writes'} ${name}`, act: top => write(top, name, text) }
  }
  const command = () => {
    const args = one(COMMANDS)()
    return { line: `git ${args.join(' ')}`, act: top => run(top, args) }
  }

  for (let step = 0; step < 14 && wrong.length === 0; step++) {
    if (random() < 0.4) {
      // The user, some time before the next call.
      at = Math.floor(Date.now() / 1000) - 10
      const x = random() < 0.6 ? edit(true) : random() < 0.5 ? { line: 'commits all', act: top => commit(top, true) } : command()
      told(`the user: ${x.line}`)
      both(x.act)
      continue
    }
    const acts = Array.from({ length: 1 + upTo(3) }, () => (random() < 0.25 ? edit(false) : random() < 0.1 ? { line: 'commits src', act: top => commit(top, false) } : command()))
    const damage = random() < 0.1 ? one([...FILES.filter(isProtected), ...NEW]) : undefined
    told(`Claude: ${acts.map(a => a.line).join('; ')}${damage ? `; damages ${damage}` : ''}`)
    const names = () => [...new Set([...namesIn(guarded), ...namesIn(twin)])]
    const open = await watch.before()
    const before = new Map(names().map(name => [name, read(guarded, name)]))
    const dirty = new Set(run(guarded, ['status', '--porcelain', '--untracked-files=all', '-z', '--no-renames']).text.split('\0').filter(Boolean).map(row => row.slice(3)))
    at = Math.floor(Date.now() / 1000)
    const waiting = () => ['MERGE_HEAD', 'SQUASH_MSG', 'CHERRY_PICK_HEAD'].map(name => read(folder, name)).join('')
    let isForgotten = false
    const ends = acts.map(a => {
      const was = waiting()
      const r = both(a.act)
      isForgotten ||= was !== '' && waiting() !== was && !/^commits|^git (commit|stash|reset -q --hard|\S+ --(abort|continue|skip))/.test(a.line)
      return r
    })
    if (trace) for (const [i, [g]] of ends.entries()) if (g?.error) console.log(`   ${acts[i].line}: ${g.error.trim().split('\n').slice(0, 3).join(' / ')}`)
    for (const [i, [g, t]] of ends.entries()) if (g && t && g.isDone !== t.isDone) wrong.push(`"${acts[i].line}" ends otherwise: ${g.error || 'done'} | ${t.error || 'done'}`)
    if (damage) write(guarded, damage, 'damage\n')
    const changes = await watch.after(open)
    if (trace) console.log(`   ${changes.map(c => `${c.path} ${c.what}${c.failed ? ` FAILED ${c.failed}` : ''}`).join(', ') || 'nothing put back'}${open.conflicts.length > 0 ? `; conflicts: ${open.conflicts}` : ''}`)
    if (open.commits.length > 0) wrong.push(`the commit ${open.commits[0].id} is said to hold a change of Claude's`)
    for (const name of new Set([...names(), ...before.keys()])) {
      const [g, t] = both(top => read(top, name))
      if (g === t) continue
      if (name.includes('~')) return end() // git has put the other side of a conflict there
      if (g === before.get(name) && open.conflicts.includes(name)) {
        // The user puts the two sides together.
        const text = changed(name, g ?? t) ?? 'both\n'
        told(`the user: puts ${name} together`)
        both(top => (write(top, name, text), run(top, ['add', name])))
      } else if (g === before.get(name) && dirty.has(name)) {
        told(`(an edit of ${name} stays)`)
        write(twin, name, g)
      } else if (changes.some(c => c.path === name) && /^<{7,} /m.test(t ?? '')) return end()
      else if (name === damage && g !== 'damage\n' && ((acts.some(a => a.line.startsWith('git reset')) && !run(twin, ['ls-files', '--', name]).text) || g?.replaceAll('\r', '') === t?.replaceAll('\r', ''))) return end()
      else if (g === undefined && before.get(name) === undefined && acts.some(a => a.line.startsWith('git cherry-pick -n'))) return end()
      else if (t === undefined && g === before.get(name) && acts.some(a => /^git (reset|restore)/.test(a.line))) return end()
      else if (isForgotten && [before.get(name), run(twin, ['show', `HEAD:${name}`]).text || undefined].includes(g)) return end()
      else wrong.push(`${name} is ${JSON.stringify(g)} and not ${JSON.stringify(t)}`)
    }
    const [g, t] = both(stateOf)
    if (g.head !== t.head) wrong.push(`HEAD is ${g.head} and not ${t.head}`)
    if (g.status !== t.status) wrong.push(`git status says ${JSON.stringify(g.status)} and not ${JSON.stringify(t.status)}`)
  }
  if (wrong.length > 0) return end()

  const acts = Array.from({ length: 2 + upTo(5) }, () => {
    const name = one([...FILES.filter(isProtected), ...NEW])
    return random() < 0.4 ? { line: `writes ${name}`, act: () => write(guarded, name, changed(name, read(guarded, name), 'CLAUDE ')) } : random() < 0.4 ? { line: 'commits all', act: () => commit(guarded, true) } : command()
  })
  const more = Array.from({ length: upTo(5) }, () => Array.from({ length: 1 + upTo(2) }, command))
  if (seed % 4 === 0) failing = 0.1
  for (const those of [acts, ...more]) {
    if (wrong.length > 0) break
    told(`Claude: ${those.map(a => a.line).join('; ')}`)
    const open = await watch.before()
    at = Math.floor(Date.now() / 1000)
    for (const a of those) a.act(guarded)
    const changes = await watch.after(open)
    if (trace) console.log(`   ${changes.map(c => `${c.path} ${c.what}${c.failed ? ` FAILED ${c.failed}` : ''}`).join(', ') || 'nothing put back'}`)
    for (const name of namesIn(guarded)) if (/CLAUDE/.test(read(guarded, name))) wrong.push(`what Claude has written stands in ${name}`)
  }
  return end()
}

async function histories(from, to, trace) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'git-'))).replace(/\\/g, '/')
  const bad = []
  for (let seed = from; seed <= to; seed++) {
    const { wrong, story } = await history(base, seed, trace)
    if (wrong.length > 0) (bad.push(seed), console.log(`seed ${seed}: ${wrong.join('; ')}\n  ${story.join('\n  ')}`))
  }
  fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 })
  console.log(`${to - from + 1} histories, ${bad.length} of them end wrong`)
  process.exitCode = bad.length > 0 ? 1 : 0
}

const [from, to] = process.argv.slice(2).map(Number)
if (from) await histories(from, to ?? from, to === undefined)
else test('git in a random order, with bend-guard and without it', async () => assert.equal(await inParts(import.meta.filename, isWindows ? 24 : 80), ''))
