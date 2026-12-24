// bend-guard: what git has put there. A checkout, a pull, a merge or a stash changes
// protected files too. Git has a number for each version of a file, so all of this is a
// comparison of numbers: of what stands in the folder and what was approved there, and of
// what is in HEAD, in the index and in the stash. What git brings may stand. What a call
// has written may not, also when it is in a commit: what this commit has brought is
// refused from then on, until the user takes it or somebody else has merged it.

import { makeFiles } from './files.ts'
import { type Disk, removeAll } from './types.ts'

// Git's output in that folder, or undefined when it failed. It throws when git has given no
// answer in time.
export type RunGit = (folder: string, args: readonly string[], more?: { stdin?: string; env?: Record<string, string> }) => Promise<string | undefined>

// The work tree that a folder is in: where it begins, git's folder for it, and the one
// that all work trees of the repository share. In one that is not the main one, .git is
// a file: gitdir: <the shared one>/worktrees/<name>
export type Repository = { top: string; dir: string; shared: string }
export async function repositoryOf(disk: Pick<Disk, 'stat' | 'read'>, folder: string): Promise<Repository | undefined> {
  for (let top = folder.replace(/\/$/, ''); ; top = top.slice(0, top.lastIndexOf('/'))) {
    const dot = await disk.stat(`${top}/.git`)
    if (dot) {
      const text = dot.kind === 'file' ? /^gitdir: (.+)$/m.exec((await disk.read(`${top}/.git`)) ?? '')?.[1] : '.git'
      const dir = text && resolved(top, text)
      return dir ? { top, dir, shared: dir.replace(/\/worktrees\/[^/]+$/, '') } : undefined
    }
    if (!top.includes('/')) return undefined
  }
}

// A path in one of git's files. It can begin in the folder of that file.
function resolved(folder: string, text: string): string {
  let path = text.trim().replace(/\\/g, '/')
  if (!/^(\/|[A-Za-z]:)/.test(path)) for (path = `${folder}/${path}`; /\/[^/]+\/\.\.\//.test(path); ) path = path.replace(/\/[^/]+\/\.\.\//, '/')
  return path
}

// The tops of all work trees of a repository. The main one of a bare one is none.
export async function topsOf(disk: Pick<Disk, 'list' | 'read'>, shared: string): Promise<string[]> {
  const others = await Promise.all(((await disk.list(`${shared}/worktrees`)) ?? []).map(async e => {
    const folder = `${shared}/worktrees/${e.name}`
    return resolved(folder, (await disk.read(`${folder}/gitdir`)) ?? '')
  }))
  return [shared, ...others].flatMap(path => (path.endsWith('/.git') ? [path.slice(0, -'/.git'.length)] : []))
}

// How the work trees were before a call, by their top: when that was, the last line of the
// log of HEAD, the commits in the stash, the latest first, and a copy of the index.
type TreeBefore = { at: number; line: string; stash: readonly string[]; index?: Copy }
export type GitBefore = { at: number; trees: ReadonlyMap<string, TreeBefore> }
// `users`: how many calls need it still.
type Copy = { file: string; version: string; users: number }

// What was approved at a path. `id`: git's number for it, cut; '': no file. Undefined: not
// known yet; then it is that of `copy`. `isLoose`: no commit held it then. `former`: the
// numbers of what was approved there earlier in this call.
export type Approved = { id?: string; copy?: string; isLoose: boolean; former?: ReadonlySet<string> }
// A path that has changed. `file`: where it is, with the links of the user followed.
export type Changed = Approved & { file: string; isThere: boolean; isLink: boolean }
export type Standing = { id: string; isLoose: boolean }
// A commit that a call has made. `files`: whose versions in it are refused. `isAgain`: one
// of them was refused before.
export type Commit = { id: string; what: string; files: string[]; isAgain: boolean }
export type Judged = {
  taken: Map<Changed, Standing> // it may stand as it is
  // Something has changed since what git has put there. `checkOut` puts it there again.
  meant: { files: Changed[]; checkOut: () => Promise<Map<Changed, Standing>> }[]
  conflicts: Set<string> // files that git has left to the user, because both sides had changed them
  commits: Commit[]
  unstaged: string[] // files that a call had changed in the index alone
  submodules: Set<string> // those of the folders that git makes and removes for one
  isSilent: boolean // git has not answered, so nothing that it has brought may stand
}

// Each time HEAD moves, git adds a line to its log:
//   <commit before> <commit after> <who> <seconds> <zone>\t<what>: <more>
type Line = { from: string; to: string; at: number; what: string }
const partsOf = (line: string): Line => {
  const [head = '', what = ''] = line.split('\t')
  const [from = '', to = ''] = head.split(' ')
  return { from, to, at: Number(/ (\d+) [+-]\d+$/.exec(head)?.[1] ?? 0), what }
}
// After these HEAD is at a commit that was there already.
const isMove = (l: Line): boolean => l.from === l.to || /^(checkout|reset|clone|initial pull|Branch: renamed|rebase finished|rebase: checkout|rebase: fast-forward|cherry-pick: fast-forward)\b|^(merge|pull)\b.*: Fast-forward\b|^(rebase|pull)\b[^(]*\((start|finish|abort|reset)\):/.test(l.what)
const isReset = (l: Line): boolean => l.what.startsWith('reset:') && l.from !== l.to
// The content of these commits comes from the index, whatever the time of their author.
const isByHand = (l: Line): boolean => /^(commit\b|rebase \(continue\): )/.test(l.what)

const isNone = (id: string): boolean => /^0+$/.test(id)
const isId = (text: string | undefined): text is string => /^[\da-f]{40,64}$/.test(text ?? '')
// Enough to tell two versions apart. '': there is none. Where git has not answered it is '?',
// which is like no version.
const cut = (id: string | undefined): string => (isId(id) && !isNone(id) ? id.slice(0, 12) : '')
const REFUSED = 20_000 // so many are remembered
const NO_LOG = 'there is no log'
const NO_ANSWER = 'git has not answered'
const INDEX = '.bend-guard-index' // the name of one of its own
const EMPTY = /^(e69de29bb2d1d6434b8b29ae775ad8c2e48c5391|473a0f4c3be8a93681a267e3b1e9a7dcda1185436fe141f7749120a303721813)$/ // a file with nothing in it
// Git cannot take such a path from a list.
const isOdd = (path: string): boolean => /[\n\r]|^"/.test(path)

const once = <T>(f: () => Promise<T>): (() => Promise<T>) => {
  let answer: Promise<T> | undefined
  return () => (answer ??= f())
}

// One version of one file, by its name in the repository.
type Version = { name: string; id: string }

// What the index has of a file. `id`: '?' in a conflict; then there are several `rows`,
// each with the mode, the number and the side. `isAway`: git was told not to put it into
// the folder.
type Entry = { name: string; id: string; rows: string[]; isTorn: boolean; isAway: boolean; isSubmodule: boolean }
type Index = (name: string) => Entry | undefined
const idIn = (index: Index, name: string): string => index(name)?.id ?? ''

// Two commits to join, and from what if that is not where they have parted.
type Pair = readonly [ours: string, theirs: string, base?: string]
type Joined = { tree: string; torn: ReadonlySet<string> }
// What the call has made, commits and entries of the stash; where HEAD was before it, and
// what the stash had.
type Others = { made: ReadonlySet<string>; put: ReadonlySet<string>; passed: readonly string[]; stash: readonly string[] }
// Versions that a call has written, by `<number or -> <name>`, each with the commits and the
// entries of the stash that have brought it.
type Refused = Map<string, Set<string>>
// The numbers of files by where they are, the index, and what git is joining.
type State = { now: ReadonlyMap<string, string>; entry: Index; side: Pair | undefined }

// `spare`: a folder of its own. `refused`: the file for the refused versions of a repository.
type Places = { spare: string; refused: (shared: string) => string }

export function makeGit(disk: Disk, isWindows: boolean, runGit: RunGit, { spare, refused }: Places) {
  let count = 0
  const git: RunGit = (...asked) => runGit(...asked).catch(() => {
    throw new Error(NO_ANSWER)
  })
  const fold = (path: string): string => (isWindows ? path.toLowerCase() : path)
  const { copyAll } = makeFiles(disk, fold)
  const keyOf = (v: Version): string => `${v.id || '-'} ${fold(v.name).replaceAll('\n', '\\n')}`
  const isIn = (no: Refused, v: Version, commit: string): boolean => no.get(keyOf(v))?.has(commit) === true
  const refuseIn = (no: Refused, v: Version, commit: string): void => void (no.get(keyOf(v))?.add(commit) ?? no.set(keyOf(v), new Set([commit])))
  const isUnder = (path: string, folder: string): boolean => fold(`${path}/`).startsWith(fold(`${folder}/`))
  const read = new Map<string, { version: string; lines: string[]; stash: string[] }>() // by top

  // The work trees that these folders are in.
  async function treesOf(folders: Iterable<string>): Promise<Repository[]> {
    const all = await Promise.all([...new Set(folders)].map(folder => repositoryOf(disk, folder)))
    return [...new Map(all.flatMap(r => (r ? [[r.top, r] as const] : []))).values()]
  }

  // The log of HEAD and the stash, read again only when they have changed.
  async function logsOf({ top, dir, shared }: Repository): Promise<{ lines: string[]; stash: string[] }> {
    const files = [`${dir}/logs/HEAD`, `${shared}/logs/refs/stash`, `${dir}/reftable/tables.list`, `${shared}/reftable/tables.list`]
    const stats = await Promise.all(files.map(f => disk.stat(f)))
    const version = stats.map(s => s && `${s.size}-${s.mtimeMs}`).join(' ')
    if (stats[0] && read.get(top)?.version === version) return read.get(top)!
    const inFile = async (file: string): Promise<string[]> => ((await disk.read(file)) ?? '').split('\n').filter(Boolean)
    const ask = (...args: string[]) => git(top, args).catch(() => undefined)
    // In tables only git can read them. It begins with the latest.
    const inTables = async (ref: string): Promise<string[]> => {
      const rows = ((await ask('log', '-g', '--date=unix', '--format=%H %gd%x09%gs', ref)) ?? '').split('\n').filter(Boolean).reverse()
      return rows.map((row, i) => row.replace(/^(\S+) \S*@\{(\d+)\}/, (_, id, at) => `${rows[i - 1]?.split(' ')[0] ?? '0'} ${id} ${at} +0000`))
    }
    const isInTables = stats[2] !== undefined || stats[3] !== undefined
    const [lines, stash] = await Promise.all(isInTables ? [inTables('HEAD'), inTables('refs/stash')] : [inFile(files[0]!), inFile(files[1]!)])
    // Git can be told to keep no log. Then only the commit is known.
    const head = lines.length > 0 ? '' : (await ask('rev-parse', '-q', '--verify', 'HEAD'))?.trim()
    const now = { version, lines: head ? [`${head} ${head} ? 0 +0000\t${NO_LOG}`] : lines, stash: stash.map(l => partsOf(l).to).reverse() }
    read.set(top, now)
    return now
  }

  // What git has not answered about: how it was before that.
  const unjudged = new Map<string, TreeBefore>()

  // A copy of the index as it is now, made again only when it has changed.
  const copies = new Map<string, Copy>() // the latest, by top
  const drop = (copy: Copy): void => void (copy.users === 0 && ![...copies.values()].includes(copy) && disk.remove(copy.file).catch(() => undefined))
  const versionOf = async ({ dir }: Repository): Promise<string | undefined> => {
    const s = await disk.stat(`${dir}/index`)
    return s && `${s.size}-${s.mtimeMs}`
  }
  async function copyIndex(r: Repository): Promise<Copy | undefined> {
    const { top, dir } = r
    const version = await versionOf(r)
    if (!version) return undefined
    const old = copies.get(top)
    if (old?.version === version) return old
    const copy: Copy = { file: `${spare}/index-${++count}`, version, users: 0 }
    if (!(await disk.copy(`${dir}/index`, copy.file).then(() => true, () => false))) return undefined
    copies.set(top, copy)
    if (old) drop(old)
    return copy
  }

  // How HEAD has moved, when there is no log of it: the commits that are new by their time.
  async function withoutLog({ top }: Repository, from: string, to: string, at: number): Promise<Line[]> {
    const rows = ((await git(top, ['log', '--reverse', '--first-parent', '--no-show-signature', '--format=%H %ct %P', `${from}..${to}`])) ?? '').split('\n').filter(Boolean).map(row => row.split(' '))
    return [{ from, to, at: 0, what: 'checkout' }, ...rows.filter(row => Number(row[1]) >= Math.floor(at / 1000)).map(([id = '', time, parent = '0']) => ({ from: parent, to: id, at: Number(time), what: 'commit' }))]
  }

  // A row is the version and the commit, with a tab between them.
  const rowsOf = (no: Refused): string[] => [...no].flatMap(([key, commits]) => [...commits].map(commit => `${key}\t${commit}`))
  const keyIn = (row: string): string => row.slice(0, row.lastIndexOf('\t'))
  async function refusedIn(r: Repository): Promise<Refused> {
    const no: Refused = new Map()
    for (const row of ((await disk.read(refused(r.shared))) ?? '').split('\n').filter(Boolean)) no.set(keyIn(row), (no.get(keyIn(row)) ?? new Set()).add(row.slice(row.lastIndexOf('\t') + 1)))
    return no
  }
  // Changes it as it stands then, and again when another session was first.
  async function remember(r: Repository, more: readonly string[], gone: ReadonlySet<string> = new Set()): Promise<void> {
    for (let tries = 0; tries < 20; tries++) {
      const version = (await disk.stat(refused(r.shared)))?.version ?? 0
      const rows = ((await disk.read(refused(r.shared))) ?? '').split('\n').filter(Boolean)
      const text = [...new Set([...rows, ...more])].filter(row => !gone.has(keyIn(row))).slice(-REFUSED).join('\n')
      if (text === rows.join('\n') || (await disk.write(refused(r.shared), text, version))) return
    }
  }

  // What git says about the rules' files in one work tree.
  function askIn({ top, dir, shared }: Repository, areas: readonly string[]) {
    // On Windows a rule can spell a name in another way than git.
    const as = (path: string): string => `:(top,literal${isWindows ? ',icase' : ''})${path}`
    const paths = [...new Set(areas.flatMap(a => (isUnder(top, a) ? [''] : isUnder(a, top) ? [a.slice(top.length + 1)] : [])))].map(as)
    const run = (...args: string[]) => git(top, ['--no-optional-locks', ...args])
    const isAncestor = async (old: string, commit: string): Promise<boolean> => (await run('merge-base', '--is-ancestor', old, commit)) !== undefined
    // Before the first commit of all there is a tree without files.
    const nothing = once(async () => ((await git(top, ['hash-object', '-t', 'tree', '--stdin'], { stdin: '' })) ?? '').trim())
    const parentOf = async (id: string): Promise<string> => (await run('rev-parse', '-q', '--verify', `${id}^`))?.trim() ?? nothing()

    // What stands in a list of changes, without what is in conflict. A submodule is a
    // repository of its own.
    const versionsIn = (raw: string): Version[] => [...raw.matchAll(/:(\d+) (\d+) [\da-f]+ ([\da-f]+) (\w)\d*\0([^\0]+)\0/g)].flatMap(([, a, b, id, how, name]) => (a === '160000' || b === '160000' || how === 'U' ? [] : [{ name: name!, id: cut(id) }]))
    const RAW = ['--raw', '-z', '--no-abbrev', '--no-renames', '--no-ext-diff']
    // The rules' files that are not the same in two commits or trees, as in the second.
    async function changes(from: string, to: string): Promise<Version[]> {
      const out = await run('diff', ...RAW, from, to, '--', ...paths)
      if (out === undefined) throw new Error(NO_ANSWER)
      return versionsIn(out)
    }
    // What the index has otherwise than HEAD.
    async function waits(): Promise<Version[]> {
      const out = (await run('diff', '--cached', ...RAW, 'HEAD', '--', ...paths)) ?? (await run('diff', '--cached', ...RAW, await nothing(), '--', ...paths))
      if (out === undefined) throw new Error(NO_ANSWER)
      return versionsIn(out)
    }
    // Commits, each with its parents and what it has changed.
    async function commits(which: readonly string[], where: readonly string[], stdin = ''): Promise<{ id: string; parents: string[]; versions: Version[] }[] | undefined> {
      const out = await git(top, ['--no-optional-locks', 'log', ...RAW, '--no-show-signature', '--format=%x01%H %P%x00', ...which, '--', ...where], { stdin })
      return out?.split('\x01').slice(1).map(block => {
        const [id = '', ...parents] = block.slice(0, block.indexOf('\0')).split(' ').filter(Boolean)
        return { id, parents, versions: versionsIn(block) }
      })
    }

    // The versions of files in commits or trees. When it is about many files, a list of all
    // that is in their folders is faster.
    async function inCommits(commits: readonly string[], names: readonly string[]): Promise<(commit: string, name: string) => string> {
      const [some, files] = [[...new Set(commits)], [...new Set(names)]]
      const ids = new Map<string, string>()
      const listed = new Set<string>()
      if (files.length > 200 && some.length <= 10) {
        const folders = [...new Set(files.map(n => (n.includes('/') ? n.slice(0, n.lastIndexOf('/')) : n)))]
        for (const c of some) {
          const lists: (string | undefined)[] = []
          for (let i = 0; i < folders.length; i += 100) lists.push(await run('ls-tree', '-r', '-z', '--full-tree', c, '--', ...folders.slice(i, i + 100).map(f => `:(top,literal)${f}`)))
          if (lists.every(list => list !== undefined)) listed.add(c)
          for (const [, id, name] of lists.join('').matchAll(/ blob ([\da-f]+)\t([^\0]+)\0/g)) ids.set(`${c} ${name}`, cut(id))
        }
      }
      const asked = some.filter(c => !listed.has(c)).flatMap(c => files.map(n => [c, n] as const))
      const plain = asked.filter(([, n]) => !isOdd(n))
      const out = plain.length > 0 ? await git(top, ['cat-file', '--batch-check=%(objectname)'], { stdin: plain.map(([c, n]) => `${c}:${n}\n`).join('') }) : ''
      const rows = out?.split('\n')
      for (const [i, [c, n]] of plain.entries()) ids.set(`${c} ${n}`, rows ? cut(rows[i]) : '?')
      for (const [c, n] of asked) if (isOdd(n)) ids.set(`${c} ${n}`, cut((await run('rev-parse', '-q', '--verify', `${c}:${n}`))?.trim()))
      return (commit, name) => ids.get(`${commit} ${name}`) ?? ''
    }

    // What stands in the folder, as git would take it now. '?': it cannot be read.
    async function inFolder(files: readonly { file: string; isThere: boolean; isLink: boolean }[]): Promise<Map<string, string>> {
      const nameOf = (file: string): string => file.slice(top.length + 1)
      const ids = new Map(files.map(f => [f.file, '']))
      const links = await disk.linksIn(files.filter(f => f.isLink && f.isThere).map(f => f.file))
      const there = files.filter(f => f.isThere && !f.isLink).map(f => f.file)
      // Git ends at the first one that it cannot read. Then each half is asked about.
      let wrong = 0
      const number = async (list: readonly string[]): Promise<void> => {
        if (list.length === 0) return
        const out = wrong > 10 ? undefined : (await git(top, ['hash-object', '--stdin-paths'], { stdin: list.map(file => `${nameOf(file)}\n`).join('') }))?.split('\n')
        if (out && list.every((_, i) => isId(out[i]))) return list.forEach((file, i) => ids.set(file, cut(out[i])))
        if (wrong > 10 || list.length === 1) return void (wrong++, list.forEach(file => ids.set(file, '?')))
        await number(list.slice(0, list.length >> 1))
        await number(list.slice(list.length >> 1))
      }
      await number(there.filter(file => !isOdd(nameOf(file))))
      for (const [file, text] of links) ids.set(file, cut((await git(top, ['hash-object', '--stdin'], { stdin: text }))?.trim()) || '?')
      for (const file of there) if (isOdd(nameOf(file))) ids.set(file, cut((await run('hash-object', '--', nameOf(file)))?.trim()) || '?')
      return ids
    }

    // The index, or a copy of it.
    async function index(copy?: string): Promise<Index | undefined> {
      const out = await git(top, ['--no-optional-locks', 'ls-files', '-v', '-s', '-z', '--', ...paths], copy ? { env: { GIT_INDEX_FILE: copy } } : {})
      if (out === undefined) return undefined
      const all = new Map<string, Entry>()
      for (const [, flag, mode, id, stage, name] of out.matchAll(/(\S) (\d+) ([\da-f]+) (\d)\t([^\0]+)\0/g)) {
        const isTorn = stage !== '0'
        all.set(fold(name!), { name: name!, id: isTorn ? '?' : cut(id), rows: [...((isTorn && all.get(fold(name!))?.rows) || []), `${mode} ${id} ${stage}`], isTorn, isAway: /s/i.test(flag!), isSubmodule: mode === '160000' })
      }
      return name => all.get(fold(name))
    }
    // The time that a file had when git has written it into the folder, or has last seen that
    // it is as in the index. '': git has only changed the entry. Undefined: it has none.
    async function timesOf(names: readonly string[], copy?: string): Promise<(name: string) => string | undefined> {
      const times = new Map<string, string>()
      const read = async (where: readonly string[]): Promise<boolean> => {
        const out = await git(top, ['--no-optional-locks', 'ls-files', '--debug', '-z', '--', ...where], copy ? { env: { GIT_INDEX_FILE: copy } } : {}).catch(() => undefined)
        for (const [, name, time] of (out ?? '').matchAll(/([^\0]+)\0  ctime: .*\n  mtime: ([\d:]+)\n(?:  .*\n)*/g)) times.set(fold(name!), time === '0:0' ? '' : time!)
        return out !== undefined
      }
      // Of all files at once it can be more than Claude Code hands over.
      if (names.length <= 300 || !(await read(paths))) for (let i = 0; i < names.length; i += 100) await read(names.slice(i, i + 100).map(as))
      return name => times.get(fold(name))
    }
    // Gives files these entries in the index, or without `rows` that of HEAD. False: it could
    // not be done.
    async function restage(entries: ReadonlyMap<string, readonly string[] | undefined>): Promise<boolean> {
      const raw = (await run('diff', '--cached', ...RAW, 'HEAD', '--', ...paths)) ?? ''
      const inHead = new Map([...raw.matchAll(/:(\d+) \d+ ([\da-f]+) [\da-f]+ \w\d*\0([^\0]+)\0/g)].map(([, mode, id, name]) => [name!, Number(mode) > 0 ? [`${mode} ${id} 0`] : []]))
      const none = `0 ${'0'.repeat((await nothing()).length)}`
      const change = (...args: string[]) => ['-c', 'core.hooksPath=/dev/null', ...args]
      // After `git add -N` the index has no version of a file. That is no entry that can be given.
      const isAnnounced = (rows: readonly string[] | undefined): boolean => rows?.length === 1 && EMPTY.test(rows[0]!.split(' ')[1]!)
      const rows = [...entries].flatMap(([name, those = inHead.get(name)]) => (those ? [none, ...(isAnnounced(those) ? [] : those)] : []).map(row => `${row}\t${name}\0`))
      const isDone = (await git(top, change('update-index', '-z', '--index-info'), { stdin: rows.join('') })) !== undefined
      for (const [name, those] of entries) if (isAnnounced(those)) await git(top, change('add', '-N', '--', `:(top,literal)${name}`))
      return isDone
    }

    // Git with a folder and an index of its own.
    async function apart<T>(f: (own: (args: string[], stdin?: string) => Promise<string | undefined>, folder: string) => Promise<T>): Promise<T> {
      const folder = `${spare}/${++count}`
      const env = { GIT_DIR: dir, GIT_WORK_TREE: folder, GIT_INDEX_FILE: `${folder}/${INDEX}` }
      try {
        await disk.write(`${folder}/.bend-guard`, '')
        return await f((args, stdin = '') => git(folder, args, { env, stdin }), folder)
      } finally {
        await removeAll(disk, folder).catch(() => undefined)
      }
    }

    // Writes files of a commit into the folder, as git does.
    const checkOut = (commit: string, names: readonly string[]): Promise<boolean> => apart(async own => (await own(['read-tree', commit])) !== undefined && (await own(['checkout-index', '-q', '-f', `--prefix=${top}/`, '-z', '--stdin'], names.join('\0'))) !== undefined)

    // The tree of a commit with these copies of files in it, or without the files.
    const treeWith = (commit: string, files: readonly { name: string; copy?: string }[]): Promise<string | undefined> => apart(async (own, folder) => {
      if ((await own(['read-tree', commit])) === undefined) return undefined
      await copyAll(files.flatMap(({ name, copy }) => (copy ? [[copy, `${folder}/${name}`] as const] : [])))
      await own(['update-index', '-z', '--add', '--remove', '--stdin'], files.map(f => f.name).join('\0'))
      return (await own(['write-tree']))?.trim()
    })
    const commitOf = async (tree: string | undefined, ...parents: string[]): Promise<string | undefined> => (tree ? (await run('-c', 'user.name=bend-guard', '-c', 'user.email=bend-guard', 'commit-tree', tree, ...parents.flatMap(p => ['-p', p]), '-m', 'edits'))?.trim() : undefined)
    // `from` with the edits of the user that no commit holds.
    const edited = async (from: string, edits: readonly { name: string; copy?: string }[]): Promise<string | undefined> => commitOf(await treeWith(from, edits), from)
    // HEAD with what is in the index.
    const staged = async (): Promise<string | undefined> => commitOf(await apart(async (own, folder) => {
      await disk.copy(`${dir}/index`, `${folder}/${INDEX}`)
      return (await own(['write-tree']))?.trim()
    }), 'HEAD')
    // The numbers of what is approved for these files. '?': git cannot tell.
    async function numbersOf(files: ReadonlyMap<string, Approved>): Promise<(name: string) => string> {
      const news = [...files].flatMap(([name, { id, copy }]) => (id === undefined && copy ? [{ name, copy }] : []))
      const tree = news.length > 0 ? await treeWith('HEAD', news) : undefined
      const at = tree ? await inCommits([tree], news.map(f => f.name)) : undefined
      return name => {
        const { id, copy } = files.get(name) ?? { id: '' }
        return id ?? (copy ? at?.(tree!, name) || '?' : '')
      }
    }

    // What git makes of two commits by itself: a tree, and the names of what it leaves to
    // the user.
    const joins = new Map<string, Promise<Joined | undefined>>()
    const joined = (pair: Pair): Promise<Joined | undefined> => {
      const key = pair.join(' ')
      if (!joins.has(key)) joins.set(key, join(pair))
      return joins.get(key)!
    }
    async function join([ours, theirs, base]: Pair): Promise<Joined | undefined> {
      const [tree, ...names] = ((await run('merge-tree', '--write-tree', '--allow-unrelated-histories', '--no-messages', '--name-only', '-z', ...(base ? [`--merge-base=${base}`] : []), ours, theirs)) ?? '').split('\0')
      if (isId(tree)) return { tree, torn: new Set(names.filter(Boolean).map(fold)) }
      // The same with a git before 2.38, for the rules' files alone. A file with a new name
      // on one side is not followed to it. Where the two have parted several times, these
      // places are joined first.
      const [first, ...more] = base ? [base] : ((await run('merge-base', '--all', ours, theirs)) ?? '').split('\n').filter(isId)
      let start = first ?? (await nothing())
      for (const other of more) start = (await commitOf((await joined([start, other]))?.tree, start, other)) ?? start
      return apart(async own => {
        const open = async (...where: string[]) => [...new Set(((await own(['ls-files', '-u', '-z', ...where])) ?? '').split('\0').filter(Boolean).map(row => row.slice(row.indexOf('\t') + 1)))]
        if ((await own(['read-tree', '-i', '-m', '--aggressive', start, ours, theirs])) === undefined) return undefined // else it would be a tree without files
        const names = await open('--', ...paths)
        for (let i = 0; i < names.length; i += 100) await own(['merge-index', '-o', '-q', 'git-merge-one-file', '--', ...names.slice(i, i + 100)])
        const torn = await open('--', ...paths)
        await own(['update-index', '-z', '--force-remove', '--stdin'], (await open()).join('\0'))
        const tree = (await own(['write-tree']))?.trim()
        return isId(tree) ? { tree, torn: new Set(torn.map(fold)) } : undefined
      })
    }

    // Which versions of these files git makes of two commits.
    async function inJoin(pair: Pair, names: readonly string[]): Promise<(name: string) => string | undefined> {
      const both = await joined(pair)
      const at = both && (await inCommits([both.tree], names))
      return name => at?.(both!.tree, name)
    }

    // The other side of what git has begun to join and has not ended, because of a
    // conflict or with --squash. `last`: the last line of the log of HEAD.
    async function waiting(last = ''): Promise<Pair | undefined> {
      const [merged, picked, moved] = ((await git(top, ['cat-file', '--batch-check=%(objectname)'], { stdin: 'MERGE_HEAD\nCHERRY_PICK_HEAD\nREBASE_HEAD\n' })) ?? '').split('\n').map(id => (isId(id) ? id : undefined))
      const squashed = /^commit ([\da-f]{40,64})$/m.exec((await disk.read(`${dir}/SQUASH_MSG`)) ?? '')?.[1]
      // These stay until there is a commit, also when nothing of it is in the index any more. A
      // rebase names its commit until it ends, also when HEAD has gone elsewhere meanwhile.
      const isInIndex = once(async () => (await run('diff', '--cached', '--quiet', 'HEAD')) === undefined)
      if (merged || (squashed && (await isInIndex()))) return ['HEAD', (merged ?? squashed)!]
      const isRebasing = moved && /^(rebase|pull)\b[^(]*\((?!finish|abort)/.test(partsOf(last).what) && (await isInIndex())
      const id = picked ?? (isRebasing ? moved : undefined)
      return id ? ['HEAD', id, await parentOf(id)] : undefined
    }
    // Which versions of these files the patch makes at which `git am` has stopped.
    async function inPatch(names: readonly string[]): Promise<((name: string) => string) | undefined> {
      if (names.length === 0 || !(await disk.stat(`${dir}/rebase-apply/applying`))) return undefined
      return apart(async own => {
        await own(['read-tree', 'HEAD'])
        await own(['apply', '--cached', ...names.map(n => `--include=${n.replace(/[\\*?[]/g, '\\$&')}`), `${dir}/rebase-apply/patch`])
        const tree = (await own(['write-tree']))?.trim()
        const at = tree ? await inCommits([tree], names) : undefined
        return at && (name => at(tree!, name))
      })
    }
    // The commits that were made on this computer, by the logs of HEAD of all work trees.
    const madeHere = once(async () => {
      const logs = [`${shared}/logs/HEAD`, ...((await disk.list(`${shared}/worktrees`)) ?? []).map(e => `${shared}/worktrees/${e.name}/logs/HEAD`)]
      const lines = (await Promise.all(logs.map(async log => ((await disk.read(log)) ?? '').split('\n')))).flat().map(partsOf)
      return new Set(lines.flatMap(l => (isMove(l) ? [] : [l.to])))
    })
    // The names of those of these versions that are refused where this commit has them: the
    // commit that has brought them there was made by a call, and nobody else has gone on
    // from it since.
    async function refusedAt(commit: string, versions: readonly Version[], no: Refused): Promise<Set<string>> {
      const hits = versions.filter(v => no.has(keyOf(v)))
      if (hits.length === 0) return new Set()
      const names = hits.map(v => v.name)
      const log = await commits(['-m', '--first-parent', commit], names.length > 200 ? paths : names.map(as))
      if (!log) throw new Error(NO_ANSWER)
      const last = new Map<string, string>() // the commit that has changed it last, by name
      for (const { id, versions } of log) for (const v of versions) if (!last.has(fold(v.name))) last.set(fold(v.name), id)
      const isContinued = async (old: string): Promise<boolean> => {
        const here = await madeHere()
        return here.size > 0 && ((await run('rev-list', '--ancestry-path', `${old}..${commit}`)) ?? '').split('\n').some(id => isId(id) && !here.has(id))
      }
      const those = hits.filter(v => isIn(no, v, last.get(fold(v.name)) ?? ''))
      const continued = new Map(await Promise.all([...new Set(those.map(v => last.get(fold(v.name))!))].map(async id => [id, await isContinued(id)] as const)))
      return new Set(those.filter(v => !continued.get(last.get(fold(v.name))!)).map(v => v.name))
    }

    // Which of these versions, new after `start`, somebody else has made. They are in a
    // commit that `start` does not know or in the stash, or git makes them of `start` and
    // such a commit, as with --squash, --no-commit or a pick. What is refused does not count,
    // nor what git makes of it. `now`: the version of any file there. `side`: what git is
    // joining just now. Every deletion looks like every other, so one counts only when all
    // that comes with it is there.
    async function byOthers(asked: readonly Version[], start: string, { made, put, passed, stash }: Others, no: Refused, now: (names: readonly string[]) => Promise<(name: string) => string>, side?: Pair): Promise<Set<Version>> {
      const names = [...new Set(asked.map(v => v.name))]
      if (names.length === 0) return new Set()
      const heads = ['FETCH_HEAD', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REBASE_HEAD', ...(side ? [side[1]] : [])]
      const listed = (await commits(['--all', '--reflog', '-m', '--ignore-missing', ...heads, ...(isNone(start) ? [] : [`^${start}`])], names.length > 200 ? paths : names.map(as)).catch(() => undefined)) ?? []
      // An entry of the stash has the index and the new files in commits of their own.
      const entryOf = new Map(listed.flatMap(({ id, parents }) => (put.has(id) || stash.includes(id) ? parents.slice(1).map(p => [p, id] as const) : [])))
      const log = listed.filter(c => !made.has(c.id) && !put.has(entryOf.get(c.id) ?? c.id))
      const there = new Set(log.flatMap(c => c.versions.filter(v => !isIn(no, v, entryOf.get(c.id) ?? c.id))).map(v => `${v.id} ${v.name}`))
      const inStash = await inCommits(stash.flatMap(s => [s, `${s}^3`]), names)
      const found = new Set(asked.filter(v => v.id !== '' && (there.has(`${v.id} ${v.name}`) || stash.some(s => !isIn(no, v, s) && [s, `${s}^3`].some(c => inStash(c, v.name) === v.id)))))
      // What git is joining just now can be older than `start`. Of others it can only make a
      // new version of a file that is there, and a deletion.
      const atStart = await inCommits([start], names)
      const isOpen = (v: Version): boolean => !found.has(v) && !isNone(start) && (side !== undefined || v.id === '' || atStart(start, v.name) !== '')
      const tips = !asked.some(isOpen) ? [] : ((await run('for-each-ref', '--count=20', '--sort=-committerdate', '--format=%(objectname)', `--no-merged=${start}`, 'refs/heads', 'refs/remotes')) ?? '').split('\n').filter(isId)
      const touching = [...new Map(log.map(c => [c.id, c])).values()].slice(0, 20)
      const pairs: Pair[] = [
        ...(side ? [[start, side[1], side[2]] as const] : []),
        ...[...new Set([...tips, ...passed, ...touching.map(c => c.id)])].filter(id => id !== start && !made.has(id)).map(id => [start, id] as const),
        ...touching.flatMap(({ id, parents: [parent] }) => (parent ? [[start, id, parent] as const] : [])),
      ]
      for (let i = 0; i < pairs.length && asked.some(isOpen); i += 8) {
        const some = (await Promise.all(pairs.slice(i, i + 8).map(async pair => ({ pair, both: await joined(pair) })))).flatMap(({ pair, both }) => (both ? [{ pair, ...both }] : []))
        const at = await inCommits(some.flatMap(({ pair, tree }) => [pair[0], pair[1], tree]), names)
        for (const { pair, tree, torn } of some) {
          const those = asked.filter(v => !found.has(v) && at(tree, v.name) === v.id && !torn.has(fold(v.name)))
          const bad = await Promise.all([pair[0], pair[1]].map(c => refusedAt(c, those.map(({ name }) => ({ name, id: at(c, name) })), no)))
          const clean = those.filter(v => !bad.some(names => names.has(v.name)))
          const isWhole = async (): Promise<boolean> => {
            const all = await changes(start, tree)
            const is = await now(all.map(v => v.name))
            return all.every(v => torn.has(fold(v.name)) || is(v.name) === v.id)
          }
          const areGone = clean.some(v => v.id === '') && (await isWhole())
          for (const v of clean) if (v.id !== '' || areGone) found.add(v)
        }
      }
      return found
    }

    // Which of these files have, byte for byte, what git writes there for the version in the
    // index. The number of a version does not tell its line ends.
    async function asWritten(names: readonly string[]): Promise<Set<string>> {
      const plain = names.filter(n => !isOdd(n))
      if (plain.length === 0) return new Set()
      const folder = `${spare}/${++count}`
      try {
        await git(top, ['checkout-index', '-q', `--prefix=${folder}/`, '-z', '--stdin'], { stdin: plain.join('\0') })
        const ids = ((await git(top, ['hash-object', '--no-filters', '--stdin-paths'], { stdin: plain.flatMap(n => [`${top}/${n}`, `${folder}/${n}`]).join('\n') })) ?? '').split('\n')
        return new Set(plain.filter((_, i) => isId(ids[2 * i]) && ids[2 * i] === ids[2 * i + 1]))
      } finally {
        await removeAll(disk, folder).catch(() => undefined)
      }
    }

    // How it stands with these files just now. `last`: the last line of the log of HEAD.
    async function state(files: readonly Changed[], last?: string): Promise<State | undefined> {
      const [now, entry, side] = await Promise.all([inFolder(files), index(), waiting(last)])
      return entry && { now, entry, side }
    }
    return { paths, run, isAncestor, nothing, parentOf, changes, waits, refusedAt, commits, inCommits, numbersOf, index, timesOf, restage, checkOut, joined, inJoin, waiting, inPatch, edited, staged, byOthers, asWritten, state }
  }
  type Ask = ReturnType<typeof askIn>

  // What a call has put into git: lines in the log of HEAD, the oldest first, those of them
  // for commits that it has `made`, and entries of the stash. `from`: where HEAD was before
  // it, and `passed`: before that, the latest first. `log` and `stash`: all that there is.
  type Since = { at: number; from: string; passed: readonly string[]; lines: readonly Line[]; made: readonly Line[]; put: readonly string[]; log: readonly string[]; stash: readonly string[] }
  async function sinceOf(r: Repository, was: TreeBefore): Promise<Since> {
    const { lines: log, stash } = await logsOf(r)
    const last = log.lastIndexOf(was.line)
    const start = Math.floor(was.at / 1000)
    const all =
      last >= 0 || !was.line ? log.slice(last + 1).map(partsOf)
      : partsOf(log.at(-1) ?? '').what === NO_LOG ? await withoutLog(r, partsOf(was.line).to, partsOf(log.at(-1)!).to, was.at)
      : log.map(partsOf).filter(l => l.at >= start) // git has shortened its log meanwhile
    const lines = all.filter(l => !isNone(l.to)) // else a branch has got a new name
    // Where the words say nothing that is known here, the time of the commit tells whether
    // it was there already.
    const unsure = lines.filter(l => !isMove(l) && !isByHand(l))
    const times = unsure.length > 0 ? await git(r.top, ['log', '--no-walk=unsorted', '--no-show-signature', '--format=%H %ct', '--stdin'], { stdin: unsure.map(l => l.to).join('\n') }) : ''
    const older = new Set((times ?? '').split('\n').map(row => row.split(' ')).flatMap(([id, time]) => (Number(time) < start ? [id!] : [])))
    return {
      at: was.at, from: partsOf(was.line).to, lines, log, stash,
      made: lines.filter(l => !isMove(l) && !older.has(l.to)),
      passed: [...new Set(log.slice(0, last + 1).slice(-200).map(l => partsOf(l).to).reverse())].slice(0, 20),
      put: stash.filter(s => !was.stash.includes(s)),
    }
  }

  // What the steps below share about one work tree. `no`: what is refused; `old`: the
  // versions of it that were before the call. `approvedAt`: what is approved for a file.
  // `isApproved`: whether these versions are, or were at some time during the call.
  // `staged`: the index before the call, if it is known, and `copy`: its file.
  type Context = { r: Repository; ask: Ask; no: Refused; old: ReadonlySet<string>; approvedAt: (name: string) => Approved | undefined; isApproved: (versions: readonly Version[]) => Promise<(v: Version) => boolean>; staged: () => Promise<Index | undefined>; copy?: string; others: Others }

  // Refuses what the call has written of it. The answer: the commits that hold such versions,
  // and the names of what git had left to the user.
  async function refuse({ made, put, at }: Since, { r, ask, no, old, isApproved, staged, others }: Context): Promise<{ commits: Commit[]; torn: Set<string> }> {
    const commits: Commit[] = []
    const torn = new Set<string>()
    // Those of these versions that nobody else has made, neither the user.
    const written = async (versions: readonly Version[], start: string, end: string, isFromIndex = true): Promise<Version[]> => {
      if (versions.length === 0) return []
      const [before, is] = await Promise.all([isFromIndex ? staged() : undefined, isApproved(versions)])
      const wasStaged = (v: Version): boolean => before !== undefined && idIn(before, v.name) === v.id && !isIn(no, v, INDEX)
      const asked = versions.filter(v => !is(v) && !wasStaged(v))
      const theirs = await ask.byOthers(asked, start, others, no, async names => {
        const at = await ask.inCommits([end], names)
        return name => at(end, name)
      })
      return asked.filter(v => !theirs.has(v))
    }

    const ids = [...new Set(made.map(l => l.to))].join('\n')
    const [text, those] = made.length === 0 ? [] : await Promise.all([
      git(r.top, ['log', '--no-walk=unsorted', '--no-show-signature', '-z', '--format=%H%x01%at%x01%P%x01%s', '--stdin'], { stdin: ids }),
      ask.commits(['--no-walk=unsorted', '-m', '--first-parent', '--stdin'], ask.paths, ids),
    ])
    if (made.length > 0 && !those) throw new Error(NO_ANSWER)
    const about = new Map((text ?? '').split('\0').map(row => row.split('\x01')).map(([id = '', time, parents = '', what = '']) => [id, { time: Number(time), parents: parents.split(' ').filter(Boolean), what }]))
    const changed = new Map(those?.map(c => [c.id, c.versions]))
    const timeOf = (l: Line): number => about.get(l.to)?.time ?? 0
    const parentsOf = (l: Line): string[] => about.get(l.to)?.parents ?? []
    const isInstead = (l: Line): boolean => !parentsOf(l).includes(l.from) // of the commit before
    // When git itself puts a commit on top of others it keeps the time of its author. So
    // does one that ends a conflict or takes the place of the one before, but what is in it
    // comes from the index; and when git moves that one, it is known by its time.
    const first = made.filter(l => !/: Merge made by /.test(l.what) && (timeOf(l) >= Math.floor(at / 1000) || isByHand(l) || isInstead(l)))
    const times = new Set(first.map(timeOf))
    const own = made.filter(l => times.has(timeOf(l)))
    // What a commit was made from: its parent, what git makes of several by itself, or the
    // commit whose place it has taken.
    const originOf = async (l: Line): Promise<{ tree: string; torn?: ReadonlySet<string> }> => {
      if (!isInstead(l)) return (parentsOf(l).length > 1 && (await ask.joined([parentsOf(l)[0]!, parentsOf(l)[1]!]))) || { tree: l.from }
      const before = own.slice(0, own.indexOf(l)).reverse().find(m => m.to === l.from)
      return before ? originOf(before) : { tree: isNone(l.from) ? await ask.parentOf(l.to) : l.from }
    }
    for (const l of made) {
      const versions = parentsOf(l)[0] === l.from ? (changed.get(l.to) ?? []) : await ask.changes(isNone(l.from) ? await ask.nothing() : l.from, l.to)
      const bad: Version[] = []
      let byGit = versions // what git has joined
      if (own.includes(l)) {
        const origin = await originOf(l)
        const isTorn = (v: Version): boolean => origin.torn?.has(fold(v.name)) === true
        const byHand = origin.tree === l.from ? versions : [...(await ask.changes(origin.tree, l.to)).filter(v => !isTorn(v)), ...versions.filter(isTorn)]
        bad.push(...(await written(byHand, l.from, l.to)))
        const is = await isApproved(versions)
        for (const v of versions.filter(isTorn)) if (!is(v)) torn.add(v.name)
        // Of a squash git keeps no trace but these.
        const marked = await Promise.all(bad.map(v => hasMarks(`${r.top}/${v.name}`)))
        for (const [i, v] of bad.entries()) if (marked[i]) torn.add(v.name)
        const names = new Set(byHand.map(v => v.name))
        byGit = versions.filter(v => !names.has(v.name))
      }
      // Of a version that is refused git makes another one.
      if (no.size > 0 && byGit.length > 0) {
        const parents = parentsOf(l)
        const before = await ask.inCommits(parents, byGit.map(v => v.name))
        const isMixed = (v: Version): boolean => v.id !== '' && parents.some(p => no.has(keyOf({ name: v.name, id: before(p, v.name) }))) && !parents.some(p => before(p, v.name) === v.id)
        bad.push(...(await written(byGit.filter(v => no.has(keyOf(v)) || isMixed(v)), l.from, l.to, false)))
      }
      for (const v of bad) refuseIn(no, v, l.to)
      const isGone = own.some(m => m.from === l.to && isInstead(m)) || (bad.length > 0 && !(await ask.run('for-each-ref', '--count=1', `--contains=${l.to}`)) && !(await ask.isAncestor(l.to, 'HEAD')))
      const files = bad.map(v => v.name).filter(name => !torn.has(name))
      if (files.length > 0 && !isGone) commits.push({ id: l.to.slice(0, 7), what: about.get(l.to)?.what ?? '', files, isAgain: bad.some(v => old.has(keyOf(v))) })
    }
    for (const s of [...put].reverse()) {
      const files = (await ask.run('rev-parse', '-q', '--verify', `${s}^3`))?.trim() // the new files, if there are any in it
      for (const v of await written([...(await ask.changes(`${s}^`, s)), ...(files ? await ask.changes(await ask.nothing(), files) : [])], `${s}^`, s)) refuseIn(no, v, s)
    }
    return { commits, torn }
  }

  // What the call has put into the index is judged like a commit. What it has written goes
  // out again: the index gets the entry back that it had. The answer: the names of these, and
  // of what git has joined with an edit of the user.
  async function refuseStaged({ from, log }: Since, { ask, no, approvedAt, isApproved, staged, others }: Context): Promise<{ bad: Set<string>; joined: Set<string> }> {
    const [all, before] = await Promise.all([ask.waits(), staged()])
    const fresh = all.filter(v => !before || idIn(before, v.name) !== v.id || isIn(no, v, INDEX))
    const is = fresh.length > 0 ? await isApproved(fresh) : () => true
    const asked = fresh.filter(v => !is(v))
    if (asked.length === 0) return { bad: new Set(), joined: new Set() }
    const [entry, side] = await Promise.all([ask.index(), ask.waiting(log.at(-1))])
    const now = async () => (name: string): string => (entry ? idIn(entry, name) : '?')
    const both = side && (await ask.joined(side))
    // Where both sides have changed a file only the user can say that it is settled.
    const isTorn = (v: Version): boolean => both?.torn.has(fold(v.name)) === true
    const theirs = await ask.byOthers(asked.filter(v => !isTorn(v)), 'HEAD', others, no, now, side)
    const rest = asked.filter(v => !theirs.has(v))
    const loose = rest.filter(v => !isTorn(v) && approvedAt(v.name)?.isLoose === true)
    const edits = loose.length > 0 ? await ask.edited('HEAD', loose.map(({ name }) => ({ name, copy: approvedAt(name)!.copy }))) : undefined
    const joined = edits ? await ask.byOthers(loose, edits, others, no, now, side) : new Set<Version>()
    const inPatch = await ask.inPatch(rest.filter(v => !joined.has(v)).map(v => v.name))
    const bad = rest.filter(v => !joined.has(v) && inPatch?.(v.name) !== v.id)

    const at = await ask.inCommits([from], bad.map(v => v.name))
    const back = new Map<string, readonly string[] | undefined>()
    for (const v of bad) {
      const had = before?.(v.name)
      if (isTorn(v) && !had?.isTorn) await ask.run('-c', 'core.hooksPath=/dev/null', 'update-index', '--unresolve', v.name)
      // The user had staged it, or it is as in HEAD, wherever that is now.
      else back.set(v.name, had?.isTorn || (before && idIn(before, v.name) !== at(from, v.name) && !isIn(no, v, INDEX)) ? (had?.rows ?? []) : undefined)
    }
    if (back.size > 0 && !(await ask.restage(back))) for (const v of bad) refuseIn(no, v, INDEX)
    return { bad: new Set(bad.map(v => v.name)), joined: new Set([...joined].map(v => v.name)) }
  }

  // A file that is not as it was approved, and git's numbers for its versions: what stands
  // there, what was approved, what HEAD has, what it had before the call, and what is in
  // the index ('?': several, in a conflict).
  type Row = { f: Changed; name: string; now: string; was: string; head: string; from: string; staged: string }
  type Source = { from: string; id: string; isLoose: boolean } // a commit or a tree, and the version in it

  // Which of these files may stand as they are, and which git has to check out once more.
  // All others are put back. `torn`: what git had left to the user in a commit since.
  async function sort(files: readonly Changed[], { now, entry, side }: State, torn: ReadonlySet<string>, inIndex: { bad: ReadonlySet<string>; joined: ReadonlySet<string> }, { from, lines, put, stash }: Since, { r, ask, no, staged, copy, others }: Context, judged: Judged): Promise<void> {
    const names = new Map(files.map(f => [entry(f.file.slice(r.top.length + 1))?.name ?? f.file.slice(r.top.length + 1), f]))
    const [at, was, before] = await Promise.all([ask.inCommits([from, 'HEAD'], [...names.keys()]), ask.numbersOf(names), staged()])
    const all = [...names].map(([name, f]): Row => ({ f, name, now: now.get(f.file)!, was: was(name), head: at('HEAD', name), from: at(from, name), staged: idIn(entry, name) }))
    const inHead = await ask.refusedAt('HEAD', all.map(({ name, head }) => ({ name, id: head })), no)
    let rows = all // those about which nothing is decided yet
    const split = (is: (row: Row) => boolean): Row[] => {
      const [those, rest]: [Row[], Row[]] = [[], []]
      for (const row of rows) (is(row) ? those : rest).push(row)
      rows = rest
      return those
    }
    const take = (those: readonly Row[], isLoose: boolean): void => those.forEach(({ f, now }) => judged.taken.set(f, { id: now, isLoose }))
    const namesOf = (those: readonly Row[]): string[] => those.map(row => row.name)
    const wasStaged = ({ name, staged }: Row): boolean => before !== undefined && idIn(before, name) === staged
    // Those of which somebody else has made this version.
    const byOthers = async (those: readonly Row[], idOf: (row: Row) => string): Promise<Set<Row>> => {
      const versions = new Map(those.map(row => [{ name: row.name, id: idOf(row) }, row]))
      return new Set([...(await ask.byOthers([...versions.keys()], 'HEAD', others, no, async () => name => idIn(entry, name), side))].map(v => versions.get(v)!))
    }

    // Both sides have changed them.
    const both = side && (await ask.joined(side))
    for (const row of split(({ name }) => entry(name)?.isTorn === true || both?.torn.has(fold(name)) === true || torn.has(name))) judged.conflicts.add(row.f.file)

    // For git they are the same, but not their bytes.
    const same = split(row => row.now === row.was)
    const written = await ask.asWritten(namesOf(same))
    for (const isLoose of [true, false]) take(same.filter(row => written.has(row.name) && row.f.isLoose === isLoose), isLoose)

    // An edit that is in no commit stays, also when git was told to throw it away. In the
    // stash it is in one. Or git has joined it with a new version.
    take(split(row => row.now === row.staged && inIndex.joined.has(row.name)), true)
    const mixed = new Set(rows.filter(row => row.f.isLoose && row.now !== row.head && row.head !== row.from && !inHead.has(row.name)))
    const commit = mixed.size > 0 ? await ask.edited(from, [...mixed].map(({ name, f }) => ({ name, copy: f.copy }))) : undefined
    const joined = commit ? await ask.inJoin(['HEAD', commit, from], namesOf([...mixed])) : undefined
    take(split(row => mixed.has(row) && joined?.(row.name) === row.now), true)
    const held = [...new Set([...lines.map(l => l.to), ...put.flatMap(s => [s, `${s}^3`])])]
    const inHeld = await ask.inCommits(held, namesOf(rows.filter(row => row.f.isLoose)))
    split(row => row.f.isLoose && row.from !== row.was && !held.some(c => inHeld(c, row.name) === row.was))

    // As in HEAD or in the index, or taken away by a sparse checkout.
    take(split(row => (row.now === row.head && !inHead.has(row.name)) || (row.now === row.staged && row.now !== row.head && !inIndex.bad.has(row.name)) || (row.now === '' && entry(row.name)?.isAway === true)), false)

    // As an entry of the stash has them, by itself or joined with what was in the index.
    const inStash: { isGone: boolean; editOf: (row: Row) => Source | undefined }[] = []
    for (const s of new Set([...others.stash, ...stash])) {
      if (rows.length === 0) break
      const [edits, before_, files] = [s, `${s}^`, `${s}^3`] // the last is for new files, if there are any
      const at = await ask.inCommits([edits, before_, files], namesOf(rows))
      const editOf = ({ name }: Row): Source | undefined => {
        const [from, id] = at(files, name) !== '' ? [files, at(files, name)] : [edits, at(edits, name)]
        return (from === files || id !== at(before_, name)) && !isIn(no, { name, id }, s) ? { from, id, isLoose: true } : undefined
      }
      take(split(row => editOf(row)?.id === row.now), true)
      const left = rows.filter(row => editOf(row)?.id)
      if (left.length === 0) continue
      const ours = left.some(row => row.staged !== row.head) ? await ask.staged() : undefined
      const both = await ask.joined([ours ?? 'HEAD', edits, before_])
      const inBoth = both && (await ask.inCommits([both.tree], namesOf(left)))
      const isJoined = (row: Row): boolean => both !== undefined && editOf(row)!.from === edits && !both.torn.has(fold(row.name)) && !(ours && row.staged !== row.head ? inIndex.bad : inHead).has(row.name)
      const comes = new Map(left.map(row => [row, isJoined(row) ? { from: both!.tree, id: inBoth!(both!.tree, row.name), isLoose: true } : editOf(row)!]))
      take(split(row => comes.get(row)?.id === row.now), true)
      inStash.push({ isGone: !stash.includes(s), editOf: row => comes.get(row) })
    }

    // As they were at the commit that a reset has left.
    const resets = lines.filter(isReset)
    const inOld = await ask.inCommits(resets.flatMap(l => [l.from, l.to]), namesOf(rows))
    const left = new Map<Row, Source>()
    for (const l of [...resets].reverse()) {
      const those = rows.filter(row => !left.has(row) && inOld(l.from, row.name) !== inOld(l.to, row.name))
      const bad = await ask.refusedAt(l.from, those.map(({ name }) => ({ name, id: inOld(l.from, name) })), no)
      for (const row of those) if (!bad.has(row.name)) left.set(row, { from: l.from, id: inOld(l.from, row.name), isLoose: false })
    }
    take(split(row => left.get(row)?.id === row.now), false)

    // The index has the time of each file that git has written into the folder. Where it has
    // none, somebody else can have made what stands there, as after a squash and a reset.
    const [is, had] = rows.length === 0 ? [] : await Promise.all([ask.timesOf(namesOf(rows)), before && ask.timesOf(namesOf(rows), copy)])
    const elsewhere = await byOthers(rows.filter(row => !is!(row.name) && row.now !== ''), row => row.now)
    take(split(row => elsewhere.has(row)), false)

    // The others are a program's, or something has changed them after git had put them there.
    // What git has put there in this call is in the index with another time. A file that a
    // reset has only taken out of the index looks like one that is gone.
    const isBack = (await Promise.all(resets.map(l => ask.isAncestor(l.to, l.from)))).some(Boolean)
    const isPut = (row: Row): boolean => (row.staged === '' ? !isBack && !wasStaged(row) : !!is!(row.name) && (is!(row.name) !== had?.(row.name) || !wasStaged(row)))
    const again = rows.filter(row => row.staged !== '?' && row.staged !== row.was && !(row.staged === row.head ? inHead : inIndex.bad).has(row.name) && isPut(row))
    if (again.length > 0) judged.meant.push({ files: again.map(row => row.f), checkOut: async () => {
      const [there, gone] = [again.filter(row => row.staged !== ''), again.filter(row => row.staged === '')]
      const isDone = there.length === 0 || (await git(r.top, ['checkout-index', '-q', '-f', '-u', '-z', '--stdin'], { stdin: namesOf(there).join('\0') })) !== undefined
      const isGone = await Promise.all(gone.map(row => !row.f.isThere || disk.remove(row.f.file).then(() => true, () => false)))
      return new Map([...(isDone ? there : []), ...gone.filter((_, i) => isGone[i])].map(row => [row.f, { id: row.staged, isLoose: false }]))
    } })
    // Where the index has no time, the file came out of the stash, or it stands there as it
    // was before a reset that has only changed the index.
    const sourceOf = (row: Row): Source | undefined => {
      if (is!(row.name) || again.includes(row)) return undefined
      const edit = inStash.find(({ isGone, editOf }) => editOf(row) && (isGone || (!!had?.(row.name) && wasStaged(row))))
      const source = edit?.editOf(row) ?? (row.staged === '' ? undefined : left.get(row))
      return source?.id && source.id !== row.was ? source : undefined
    }
    const sources = new Map(rows.flatMap(row => (sourceOf(row) ? [[row, sourceOf(row)!] as const] : [])))
    for (const from of new Set([...sources.values()].map(s => s.from))) {
      const those = [...sources].filter(([, s]) => s.from === from)
      judged.meant.push({ files: those.map(([row]) => row.f), checkOut: async () => new Map((await ask.checkOut(from, those.map(([row]) => row.name))) ? those.map(([row, { id, isLoose }]) => [row.f, { id, isLoose }]) : []) })
    }
  }

  // Whether a file has the marks of a conflict in it.
  const hasMarks = async (file: string): Promise<boolean> => /^<{7,} [^]*^>{7,} /m.test((await disk.read(file)) ?? '')

  // The work trees after a call, each with how it was before. One that is new has no log yet
  // then. In a folder that a rule names a new one is a program's work, unless it is a
  // submodule at the commit that the repository around it has noted.
  async function treesAfter(before: GitBefore, homes: Iterable<string>, areas: readonly string[]): Promise<Map<Repository, TreeBefore>> {
    const all = await treesOf([...before.trees.keys(), ...homes])
    const known = all.filter(r => before.trees.has(r.top))
    const isNoted = async (r: Repository): Promise<boolean> => {
      const outer = nearest(known, r.top.slice(0, r.top.lastIndexOf('/')))
      const entry = outer && (await askIn(outer, areas).index().catch(() => undefined))
      const head = partsOf((await logsOf(r)).lines.at(-1) ?? '').to
      return head !== '' && entry?.(r.top.slice(outer!.top.length + 1))?.id === cut(head)
    }
    const trees = await Promise.all(all.map(async (r): Promise<(readonly [Repository, TreeBefore])[]> => {
      const was = before.trees.get(r.top)
      return was ? [[r, was]] : !areas.some(a => isUnder(r.top, a)) || (await isNoted(r)) ? [[r, { at: before.at, line: '', stash: [] }]] : []
    }))
    return new Map(trees.flat())
  }

  return {
    // Before a call. `folders`: where the rules' paths are, and the repositories in them.
    before: async (folders: Iterable<string>, at: number): Promise<GitBefore> => ({
      at,
      trees: new Map(await Promise.all((await treesOf(folders)).map(async (r): Promise<[string, TreeBefore]> => {
        const old = unjudged.get(r.top)
        const [{ lines, stash }, index] = old ? [{ lines: [], stash: [] }, old.index] : await Promise.all([logsOf(r), copyIndex(r)])
        if (index) index.users++
        return [r.top, old ?? { at, line: lines.at(-1) ?? '', stash, index }]
      }))),
    }),
    // Nobody needs it any more.
    release: (before: GitBefore): void => {
      for (const { index } of before.trees.values()) if (index) (index.users--, drop(index))
    },
    // The numbers of these files byte for byte, in their order.
    hashes: async (folder: string, files: readonly string[]): Promise<string[] | undefined> => {
      if (files.some(f => isOdd(f))) return undefined
      const ids = (await git(folder, ['hash-object', '--no-filters', '--stdin-paths'], { stdin: files.join('\n') }).catch(() => undefined))?.split('\n')
      return ids && files.every((_, i) => isId(ids[i])) ? ids : undefined
    },
    // At the end of a session.
    end: (): Promise<void> => removeAll(disk, spare).catch(() => undefined),

    // Whether HEAD, the index or the stash is another one since.
    hasMoved: async (before: GitBefore): Promise<boolean> => (await Promise.all((await treesOf(before.trees.keys())).map(async r => {
      const [was, now, index] = [before.trees.get(r.top)!, await logsOf(r), await versionOf(r)]
      return was.line !== (now.lines.at(-1) ?? '') || was.stash.join() !== now.stash.join() || was.index?.version !== index
    }))).some(Boolean),

    // Whether git is changing files just now.
    isBusy: async (before: GitBefore): Promise<boolean> => (await Promise.all((await treesOf(before.trees.keys())).map(r => disk.stat(`${r.dir}/index.lock`)))).some(Boolean),

    // How these files stand that the user has changed, which takes them. `gone`: what HEAD
    // has and somebody has deleted, if `isFirst`. Undefined: there is no repository.
    status: async (files: readonly Changed[], folders: Iterable<string>, areas: readonly string[], isFirst: boolean): Promise<{ standing: Map<Changed, Standing>; gone: string[] } | undefined> => {
      const trees = await treesOf(folders)
      if (trees.length === 0) return undefined
      const standing = new Map<Changed, Standing>()
      const gone: string[] = []
      await Promise.all(trees.map(async r => {
        const ask = askIn(r, areas)
        const those = files.filter(f => nearest(trees, f.file) === r)
        const last = (await logsOf(r)).lines.at(-1)
        const [state, deleted] = await Promise.all([ask.state(those, last), isFirst ? ask.run('diff', '--name-only', '-z', '--diff-filter=D', 'HEAD', '--', ...ask.paths) : '']).catch(() => [])
        for (const name of (deleted ?? '').split('\0').filter(Boolean)) gone.push(`${r.top}/${name}`)
        if (!state || those.length === 0) return
        const { now, entry, side } = state
        const nameOf = (f: Changed): string => entry(f.file.slice(r.top.length + 1))?.name ?? f.file.slice(r.top.length + 1)
        const names = those.map(nameOf)
        const [at, joined] = await Promise.all([ask.inCommits(['HEAD'], names), side && ask.inJoin(side, names)]).catch(() => [])
        if (!at) return
        for (const [i, f] of those.entries()) {
          const [id, name] = [now.get(f.file)!, names[i]!]
          if (id === '?') continue
          const isSide = async (e = entry(name)): Promise<boolean> => e?.isTorn === true && (e.rows.some(row => cut(row.split(' ')[1]) === id) || (await hasMarks(f.file)))
          standing.set(f, { id, isLoose: !(id === at('HEAD', name) || id === joined?.(name) || (await isSide())) })
        }
        await remember(r, [], new Set(those.map((f, i) => keyOf({ name: names[i]!, id: now.get(f.file)! }))))
      }))
      return { standing, gone }
    },

    // After a call that has changed these files and folders, or has moved HEAD, the index or
    // the stash. `homes`: as `folders` before it. `approvedAt`: what is approved at any path.
    after: async (files: readonly Changed[], folders: readonly string[], before: GitBefore, homes: Iterable<string>, areas: readonly string[], approvedAt: (file: string) => Approved | undefined): Promise<Judged> => {
      const judged: Judged = { taken: new Map(), meant: [], conflicts: new Set(), commits: [], unstaged: [], submodules: new Set(), isSilent: false }
      const trees = await treesAfter(before, homes, areas)
      const judge = async (r: Repository, was: TreeBefore): Promise<void> => {
        const ask = askIn(r, areas)
        if (ask.paths.length === 0) return // no rule is about it
        const those = files.filter(f => nearest([...trees.keys()], f.file) === r)
        const isStaged = (await versionOf(r)) !== was.index?.version
        const since = await sinceOf(r, was)
        if (those.length === 0 && folders.length === 0 && !isStaged && since.put.length === 0 && since.made.length === 0) return
        const no = await refusedIn(r)
        const old = new Set(no.keys())
        const rows = new Set(rowsOf(no))
        const context: Context = {
          r, ask, no, old,
          approvedAt: name => approvedAt(`${r.top}/${name}`),
          isApproved: async versions => {
            const all = new Map(versions.map(({ name }) => [name, approvedAt(`${r.top}/${name}`) ?? { id: '', isLoose: false }]))
            const is = await ask.numbersOf(all)
            return v => v.id === is(v.name) || all.get(v.name)?.former?.has(v.id) === true
          },
          staged: once(async () => (was.index && (await disk.stat(was.index.file)) ? ask.index(was.index.file) : undefined)),
          copy: was.index?.file,
          others: { made: new Set(since.made.map(l => l.to)), put: new Set(since.put), passed: since.passed, stash: was.stash },
        }
        try {
          const [{ commits, torn }, state] = await Promise.all([refuse(since, context), those.length > 0 ? ask.state(those, since.log.at(-1)) : undefined])
          judged.commits.push(...commits.map(c => ({ ...c, files: c.files.map(name => `${r.top}/${name}`) })))
          const inIndex = isStaged ? await refuseStaged(since, context) : { bad: new Set<string>(), joined: new Set<string>() }
          if (folders.length > 0) for (const index of [state?.entry ?? (await ask.index()), await context.staged()]) for (const folder of folders) if (isUnder(folder, r.top) && index?.(folder.slice(r.top.length + 1))?.isSubmodule) judged.submodules.add(folder)
          if (state) await sort(those, state, torn, inIndex, since, context, judged)
          else if (those.length > 0) throw new Error(NO_ANSWER)
          for (const name of inIndex.bad) if (!those.some(f => fold(f.file) === fold(`${r.top}/${name}`))) judged.unstaged.push(`${r.top}/${name}`)
        } finally {
          const more = rowsOf(no).filter(row => !rows.has(row))
          if (more.length > 0) await remember(r, more)
        }
      }
      await Promise.all([...trees].map(async ([r, was]) => {
        try {
          await judge(r, was)
          const old = unjudged.get(r.top)
          unjudged.delete(r.top)
          if (old?.index) (old.index.users--, drop(old.index))
        } catch (e) {
          if ((e as Error).message !== NO_ANSWER) throw e
          judged.isSilent = true
          if (!unjudged.has(r.top)) {
            unjudged.set(r.top, was)
            if (was.index) was.index.users++
          }
        }
      }))
      return judged
    },
  }
}

// The innermost work tree that a file is in.
const nearest = (trees: readonly Repository[], file: string): Repository | undefined => trees.filter(({ top }) => `${file}/`.toLowerCase().startsWith(`${top}/`.toLowerCase())).sort((a, b) => b.top.length - a.top.length)[0]
