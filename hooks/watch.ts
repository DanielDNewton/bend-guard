// bend-guard: the watch. After a call the protected files are what they were before
// it, whatever program ran. `Repair.steps` (Bend, proven) says what has to happen to
// one path; this file looks, keeps copies and does it.
//
// The state is on the disk, because all sessions of a project share it:
//
//   truth.json          each protected path with the version that is approved
//   files/<n>/<path>    a copy of each approved version
//   open/<call>.json    a call is running; its session writes it again every 30 s
//   about/<call>.json   what else others have to know of it
//   changed/<t>/<path>  versions that were put back, with what.json as their list. One that
//                       was replaced by a newer one stays in files/, and what.json says where
//
// A difference that nobody's call can have made is the user's own edit and
// becomes the truth. While any call is open, in any session, nothing is learned.

import { each } from './call.ts'
import { CLOSED, FOLDER, LINK, type Stamp, type Way, isCopy, isFile, makeFiles, sizeOf, stampOf, timeOf } from './files.ts'
import type { Changed, Commit, GitBefore, Standing, makeGit } from './git.ts'
import { type BendMaybe, type Checker, type Disk, PART, removeAll } from './types.ts'

// `failed`: why it could not be put back; `isOver`: nor will it be. `note`: what else there
// is to know. `isOlder`: it was like that before the call. `copy`: files/<n>/<path>, where
// the version lies that was replaced by a newer one, and `id`, git's number for it.
export type Change = { path: string; line: number; what: 'changed' | 'deleted' | 'added'; isFolder?: true; failed?: string; isOver?: true; note?: string; isOlder?: true; copy?: string; id?: string }
// `repaired`: what an earlier call had left behind. `learned`: what the user has
// changed since. `uncovered`: files of which no copy could be made. `unclear`, known
// after the call: what was changed before it while another call was open, so that it
// can be the user's edit or damage. It is put back when that other call ends.
// `isKnown`: there were copies. `commits`: those that the call has made with versions that
// nobody may write. `unstaged`: files that it had changed in git's index alone.
// `conflicts`: files that were put back in the middle of a merge.
export type Open = { mark: string; isKnown: boolean; git?: GitBefore; calls: number | undefined; before: Seen; edits: Edits; repaired: Change[]; learned: string[]; uncovered: string[]; unclear: string[]; commits: Commit[]; unstaged: string[]; conflicts: string[] }
// Versions that stood there before a call and were not yet learned, each with a copy.
type Edits = readonly { path: string; stamp: Stamp; copy: string }[]

type Place = {
  disk: Disk
  steps: Checker['Repair.steps']
  root: string
  isTree?: boolean // a work tree of git beside the project's own, which can go as a whole
  folder: string // where the state is
  zones: readonly { path: string; line: number }[] // of the rules; line 0: bend-guard's own
  isWindows: boolean
  session: string
  now: () => Promise<number>
  git?: ReturnType<typeof makeGit>
}

// Programs write these beside what they read, and git keeps its own there. They are no
// part of what a rule names.
const CACHE = /^(__pycache__|\.(pytest|mypy|ruff)_cache|\.DS_Store|Thumbs\.db|desktop\.ini|\.git)$/i

type Version = { path: string; stamp: Stamp }
// `links`: what was one just then, of the paths that lead to a rule's path.
// `repositories`: folders that git has a repository in.
type Seen = Map<string, Version> & { links: Set<string>; repositories: Set<string> }
// `copy`: the name of the folder under files/ that holds its copy. `mode`: its rights.
// `text`: of a link, what stands in it. `id`: git's number for it. `isLoose`: maybe no
// commit holds it.
type File = { path: string; stamp: Stamp; copy: string; mode?: string; id?: string; isLoose?: boolean; text?: string }
type Link = { to: string; text: string }
// `owed`: what could not be put back yet. `gone`: what the user has deleted and git still
// has. `links`: those on the way to a rule's path, and where they lead.
type Truth = { files: Map<string, File>; owed: Set<string>; gone: Set<string>; links: Map<string, Link>; version: number }

export const BEAT = 30_000
const EARLIER = 'earlier' // in changed/<t>: the edit that stood there before the call
const LARGE = 1_000_000
const STALE = 4 * BEAT
const STOPPED = 'the user has stopped the call'
const ROOM = 4_000_000 // for truth.json: Claude Code writes no larger file

const maybe = (v: string | undefined): BendMaybe<string> => (v === undefined ? { $: 'None' } : { $: 'Some', value: v })
const depth = (path: string): number => path.split('/').length
// For a/b these are a and a/b.
const wayTo = (path: string): string[] => path.split('/').map((_, i, all) => all.slice(0, i + 1).join('/'))
const reason = (e: unknown): string => String((e as Error)?.message ?? e).slice(0, 200)

export type Watch = ReturnType<typeof makeWatch>

// A folder is only worth a word when nothing in it is named.
export const worthy = (changes: readonly Change[]): Change[] => (changes.some(c => !c.isFolder) ? changes.filter(c => !c.isFolder) : [...changes])

// The copies, as files/<n>/<path>, that truth.json names or a what.json, if it can be read.
export function copiesIn(text: string | undefined): string[] | undefined {
  try {
    const { files = [], changes = [] } = JSON.parse(text ?? '') as { files?: string[][]; changes?: Change[] }
    return [...files.flatMap(([path, , copy]) => (copy ? [`files/${copy}/${path}`] : [])), ...changes.flatMap(c => c.copy ?? [])]
  } catch {
    return undefined
  }
}

// Of all calls and copies of this session: no two have the same name.
let count = 0

export function makeWatch({ disk, steps, root, isTree = false, folder, zones, isWindows, session, now, git }: Place) {
  const fold = (path: string): string => (isWindows ? path.toLowerCase() : path)
  const full = (path: string): string => `${root.replace(/\/$/, '')}/${path}`
  const areas = zones.map(z => ({ ...z, key: fold(z.path) })).sort((a, b) => b.key.length - a.key.length)
  const areaOf = (key: string) => areas.find(a => key === a.key || key.startsWith(`${a.key}/`))
  const lineOf = (path: string): number => areaOf(fold(path))?.line ?? 0
  const { stampAt, stampsAt, inBulk, copyAll } = makeFiles(disk, fold)

  // One step at a time in this session. Between sessions truth.json is written with
  // compare and set, and two repairs of one path do the same.
  let last: Promise<unknown> = Promise.resolve()
  const alone = <T>(f: () => Promise<T>): Promise<T> => {
    const mine = last.then(f, f)
    last = mine.catch(() => undefined)
    return mine
  }

  // ---------------------------------------------------------------- looking

  // At the files of the rules, or with another `at` at copies of them.
  async function look(at = full): Promise<Seen> {
    const seen: Seen = Object.assign(new Map<string, Version>(), { links: new Set<string>(), repositories: new Set<string>() })
    const put = (path: string, stamp: Stamp) => void seen.set(fold(path), { path, stamp })
    const walk = async (dir: string, tries = 0): Promise<void> => {
      const entries = await disk.list(at(dir))
      if (entries === undefined) {
        // Gone or something else since its parent was listed. Or it cannot be read:
        // no reason to take all that is in it for deleted.
        const s = await stampAt(at(dir))
        if (s === FOLDER && tries < 3) return walk(dir, tries + 1)
        return void (s ? put(dir, s === FOLDER ? CLOSED : s) : seen.delete(fold(dir)))
      }
      if (entries.some(e => e.name === '.git')) seen.repositories.add(dir)
      await Promise.all(entries.filter(e => !CACHE.test(e.name)).map(async e => {
        const path = `${dir}/${e.name}`
        put(path, e.isLink || e.kind === 'other' ? LINK : e.kind === 'dir' ? FOLDER : stampOf(e))
        if (e.kind === 'dir' && !e.isLink) await walk(path)
      }))
    }
    await Promise.all(zones.map(async ({ path }) => {
      const noteLinks = (): Promise<unknown> => Promise.all(wayTo(path).slice(0, -1).map(async p => (await disk.stat(at(p)))?.isLink && seen.links.add(fold(p))))
      await noteLinks()
      const s = await disk.stat(at(path))
      if (!s) return
      if (s.isLink) seen.links.add(fold(path))
      put(path, s.kind === 'dir' ? FOLDER : s.kind === 'file' ? stampOf(s) : LINK)
      if (s.kind === 'dir') await walk(path)
      await noteLinks() // it can have been made after the first look for it
    }))
    return seen
  }

  // -------------------------------------------------------------- the truth

  const truthFile = `${folder}/truth.json`
  const beforeFile = `${folder}/truth.before.json` // as it was before the last change
  let known: Truth | undefined

  const parsed = (text: string | undefined, version: number): Truth => {
    const { files, owed, gone, links } = JSON.parse(text ?? '') as { files: [path: string, stamp: string, copy: string, mode: string, id: string, isLoose: 0 | 1, text?: string][]; owed: string[]; gone: string[]; links: [path: string, link: Link][] }
    return { files: new Map(files.map(([path, stamp, copy, mode, id, isLoose, text]) => [fold(path), { path, stamp, copy, mode: mode || undefined, id: id || undefined, isLoose: isLoose === 1, text }])), owed: new Set(owed), gone: new Set(gone), links: new Map(links), version }
  }

  async function readTruth(): Promise<Truth | undefined> {
    const version = (await disk.stat(truthFile))?.version
    if (version === undefined) return undefined
    if (known?.version === version) return known
    const text = (await disk.read(truthFile)) ?? ''
    try {
      return (known = parsed(text, version))
    } catch {
      // Another session is in the middle of writing it, or was cut off there. A write
      // with a condition waits for the first and then misses.
      if (!(await disk.write(truthFile, text, version))) return readTruth()
    }
    try {
      return (known = parsed(await disk.read(beforeFile), (await disk.stat(truthFile))!.version!))
    } catch {
      return undefined
    }
  }

  // In one step: a session that is cut off leaves the old text or the new one.
  async function replace(path: string, text: string): Promise<void> {
    const draft = `${folder}/changed/${await stampNow()}-${++count}.json`
    await disk.write(draft, text)
    await disk.move(draft, path)
  }

  const textOf = (t: Truth): string => JSON.stringify({ files: [...t.files.values()].map(f => [f.path, f.stamp, f.copy, f.mode ?? '', f.id ?? '', f.isLoose ? 1 : 0, ...(f.text ? [f.text] : [])]), owed: [...t.owed], gone: [...t.gone], links: [...t.links] })

  // Changes the truth as it stands then, and again when another session was first.
  async function amend(change: (t: Truth) => void): Promise<Truth> {
    for (;;) {
      const old = await readTruth()
      const next: Truth = { files: new Map(old?.files), owed: new Set(old?.owed), gone: new Set(old?.gone), links: new Map(old?.links), version: 0 }
      change(next)
      const there = (await disk.stat(truthFile))?.version ?? 0
      if (old && old.version !== there) continue
      if (old) await replace(beforeFile, textOf(old))
      if (await disk.write(truthFile, textOf(next), there)) return (await readTruth())!
    }
  }

  const copyOf = (copy: string, path: string): string => `${folder}/files/${copy}/${path}`

  async function isSame(a: string, b: string): Promise<boolean> {
    for (let from = 0; ; from += PART) {
      const [x, y] = await Promise.all([disk.bytes(a, from), disk.bytes(b, from)])
      if (x === undefined || x !== y) return false
      if (x.length < (PART / 3) * 4) return true
    }
  }

  // Which of these paths still have the approved content, whatever their times say: they
  // were only touched, or written again. Git compares many files faster than they are read.
  const touched = new Map<string, string>() // those that were found just now, with the versions
  async function approvedOf(keys: readonly string[], seen: Seen, truth: Truth | undefined): Promise<Set<string>> {
    const asked = keys.flatMap(key => {
      const [n, t] = [seen.get(key), truth?.files.get(key)]
      return n && t?.copy && isFile(n.stamp) && sizeOf(n.stamp) === sizeOf(t.stamp) ? [{ key, files: [full(n.path), copyOf(t.copy, t.path)] as const, of: `${n.stamp} ${t.copy}` }] : []
    })
    const news = asked.filter(a => touched.get(a.key) !== a.of)
    const ids = news.length > 5 * disk.few ? await git?.hashes(root, news.flatMap(a => a.files)) : undefined
    const are = await Promise.all(news.map(({ files }, i) => (ids ? ids[2 * i] === ids[2 * i + 1] : isSame(...files))))
    for (const [i, { key, of }] of news.entries()) if (are[i]) touched.set(key, of)
    return new Set(asked.filter(a => touched.get(a.key) === a.of).map(a => a.key))
  }

  // Copies these versions into a new folder of their own, where nobody writes again. The
  // answer names it for each copy that is right: a file can have changed since the look,
  // or cannot be read. `folders`: copied as a whole first, which is many times faster.
  async function copiesOf(files: readonly Version[], folders: readonly string[] = []): Promise<Map<string, string>> {
    const name = `${(await now()).toString(36)}-${session}-${++count}`
    const at = (path: string): string => copyOf(name, path)
    await Promise.all(folders.map(f => disk.clone(full(f), at(f)).catch(() => undefined)))
    const cloned = folders.length > 0 ? await look(at) : undefined
    const rest = files.filter(f => !isCopy(cloned?.get(fold(f.path))?.stamp, f.stamp))
    const copies = await copyAll(rest.map((f): Way => [full(f.path), at(f.path)]))
    const wrong = new Set(rest.filter(f => !isCopy(copies.get(at(f.path)), f.stamp)))
    return new Map(files.filter(f => !wrong.has(f)).map(f => [fold(f.path), name]))
  }

  // ------------------------------------------------------------------- git

  // Where a file is, when the user's links on the way to it are followed.
  function fileOf(path: string, links: ReadonlyMap<string, Link>): string {
    const way = wayTo(path).reverse().find(w => links.has(fold(w)))
    return way ? links.get(fold(way))!.to + path.slice(way.length) : full(path)
  }
  // Where the rules' files are, and the links to them.
  const placesOf = (links: ReadonlyMap<string, Link>): string[] => [...new Set(areas.flatMap(a => [full(a.path), fileOf(a.path, links)]))]
  // Where the repositories are that these files can be in.
  const homesOf = (seen: Seen, links: ReadonlyMap<string, Link>): Set<string> => new Set([...placesOf(links).map(p => p.slice(0, p.lastIndexOf('/')) || '/'), ...[...seen.repositories].map(r => fileOf(r, links))])

  // How these versions stand with git, if there is a repository.
  async function standings(keys: readonly string[], seen: Seen, old: Truth | undefined, links: ReadonlyMap<string, Link>): Promise<Map<string, Standing>> {
    const files = new Map<string, Changed>()
    for (const key of keys) {
      const v = seen.get(key) ?? old?.files.get(key)
      if (v && v.stamp !== FOLDER) files.set(key, { file: fileOf(v.path, links), isThere: seen.has(key), isLink: v.stamp === LINK, isLoose: true })
    }
    const known = await git?.status([...files.values()], homesOf(seen, links), placesOf(links), !old)
    const all = new Map<string, Standing>([...files].flatMap(([key, f]) => (known?.standing.has(f) ? [[key, known.standing.get(f)!] as const] : [])))
    // Deleted before the rules were approved.
    for (const path of (known?.gone ?? []).map(fold)) if (path.startsWith(fold(full('')))) all.set(path.slice(full('').length), { id: '', isLoose: true })
    return all
  }

  // Takes the versions that stand there now for the truth, if `isSure` once they are
  // copied. What they replace is noted in changed/, because it can be damage that nobody
  // saw happen. A file that cannot be copied is not learned, and tried again at the
  // next look. `fromGit`: how those stand that git has brought.
  async function learn(keys: readonly string[], seen: Seen, { isSure = async () => true, fromGit }: { isSure?: () => Promise<boolean>; fromGit?: ReadonlyMap<string, Standing> } = {}): Promise<{ learned: string[]; uncovered: string[] } | undefined> {
    if ([...seen.values()].reduce((n, s) => n + s.path.length + s.stamp.length + session.length + 44, 0) > ROOM) throw new Error(`the rules name folders with ${seen.size} files, and that is more than bend-guard can hold. Name smaller ones`)
    const old = await readTruth()
    const news = new Map<string, File | undefined>()
    const changed: Version[] = []
    const same = await approvedOf(keys, seen, old)
    for (const key of keys) {
      const n = seen.get(key)
      if (!n || !isFile(n.stamp)) news.set(key, n && { ...n, copy: '' })
      else if (same.has(key)) news.set(key, { ...n, copy: old!.files.get(key)!.copy })
      else changed.push(n)
    }
    const outer = areas.filter(a => seen.get(a.key)?.stamp === FOLDER && !areas.some(b => a.key.startsWith(`${b.key}/`)))
    const copies = await copiesOf(changed, old ? [] : [...new Set(outer.map(a => a.path))])
    for (const n of changed) if (copies.has(fold(n.path))) news.set(fold(n.path), { ...n, copy: copies.get(fold(n.path))! })
    const uncovered = changed.filter(n => !copies.has(fold(n.path))).map(n => n.path)
    const replaced = [...news].flatMap(([key, v]) => {
      const t = old?.files.get(key)
      return t?.copy && t.copy !== v?.copy ? [{ key, change: { path: t.path, line: lineOf(t.path), what: v ? 'changed' : 'deleted', copy: `files/${t.copy}/${t.path}`, id: t.id } as Change, size: Number(sizeOf(t.stamp)) }] : []
    })
    const there = [...news.values()].flatMap(v => (v ? [v] : []))
    // Of the links on the way only the user makes new ones.
    const on = ways(fromGit ? [...news.keys()] : areas.map(a => a.key)).filter(p => seen.links.has(fold(p)))
    const [modes, texts, ends] = await Promise.all([disk.modes(there.filter(v => v.copy || v.stamp === FOLDER).map(v => full(v.path))), disk.linksIn([...there.filter(v => v.stamp === LINK).map(v => v.path), ...on].map(full)), Promise.all(on.map(p => disk.real(full(p))))])
    const links = new Map(on.map((p, i) => [fold(p), { to: ends[i] ?? '', text: texts.get(full(p)) ?? '' }] as const))
    const standing = fromGit ?? (await standings(keys, seen, old, links))
    if (!(await isSure())) return undefined
    await amend(t => {
      for (const [key, v] of news) {
        const how = standing.get(key)
        if (v) t.files.set(key, { ...v, mode: modes.get(full(v.path)), text: texts.get(full(v.path)), id: how?.id, isLoose: how?.isLoose ?? true })
        else t.files.delete(key)
        t.owed.delete(key)
        t.gone.delete(key)
      }
      for (const [key, how] of standing) if (how.isLoose && !seen.has(key) && areaOf(key)) t.gone.add(key)
      for (const p of ways(fromGit ? [...news.keys()] : areas.map(a => a.key))) t.links.delete(fold(p))
      for (const [key, link] of links) t.links.set(key, link)
    })
    if (replaced.length > 0) {
      for (const { key, change, size } of replaced) {
        // A large file that a program of the user writes all the time would fill the disk.
        if (size > LARGE && keptOnce.has(key)) {
          await disk.remove(`${folder}/${change.copy}`).catch(() => undefined)
          delete change.copy
        }
        keptOnce.add(key)
      }
      await note(await stampNow(), fromGit ? 'brought' : 'learned', replaced.map(r => r.change))
    }
    return { learned: replaced.map(r => r.change.path), uncovered }
  }

  const isoOf = (at: number): string => new Date(at).toISOString().replace(/[:.]/g, '-')
  const stampNow = async (): Promise<string> => `${isoOf(await now())}-${session}`
  const note = (time: string, how: 'put back' | 'learned' | 'brought' | 'kept', changes: readonly Change[]): Promise<boolean> => disk.write(`${folder}/changed/${time}/what.json`, JSON.stringify({ how, changes }))

  const newLinks = (seen: Seen, truth: Truth | undefined): string[] => [...seen.links].filter(l => !truth?.links.has(l))
  const isUnder = (key: string, folders: Iterable<string>): string | undefined => [...folders].find(f => key === f || key.startsWith(`${f}/`))

  // The truth can name more than these zones: another session knows newer rules. A
  // folder that cannot be read says nothing about what is in it.
  function differences(truth: Truth | undefined, seen: Seen): string[] {
    const closed = [...seen].flatMap(([key, s]) => (s.stamp === CLOSED ? [key] : []))
    return [...new Set([...(truth?.files.keys() ?? []), ...seen.keys()])].filter(k => truth?.files.get(k)?.stamp !== seen.get(k)?.stamp && areaOf(k) && !isUnder(k, closed))
  }

  // ------------------------------------------------------------- the repair

  // The paths that lead to the rules' paths of these keys.
  const ways = (keys: readonly string[]): string[] => [...new Set(areas.filter(a => keys.some(k => areaOf(k) === a)).flatMap(a => wayTo(a.path)))]

  // A link that a program has put on one of these ways would lead the repair to files
  // that no rule names, so it goes. One of the user's that is gone, or leads somewhere
  // else, is made again. Where that cannot be, its files come back in its place: `lost`.
  // `notes`: what was wrong with a link.
  async function clear(truth: Truth, keys: readonly string[], kept: string): Promise<{ isCleared: boolean; made: string[]; lost: Set<string>; notes: Map<string, string> }> {
    const made: string[] = []
    const lost = new Set<string>()
    const notes = new Map<string, string>()
    let isCleared = false
    // From the top: what is behind a new link is not ours.
    for (const path of ways(keys)) {
      const was = truth.links.get(fold(path))
      const s = await disk.stat(full(path))
      const is = s?.isLink ? ((await disk.real(full(path))) ?? '') : undefined
      if (is === was?.to) continue
      isCleared = true
      if (s?.isLink)
        await disk.remove(full(path)).catch(async e => {
          if ((await disk.stat(full(path)))?.isLink) throw e // else another session was first
        })
      if (!was) {
        notes.set(fold(path), `${path} had become a link to ${is}`)
        continue
      }
      try {
        if (s && !s.isLink) await disk.move(full(path), `${kept}/${path}`) // not a folder: that one stays
        await disk.makeLink(was.text, full(path))
        made.push(path)
      } catch {
        lost.add(fold(path))
        notes.set(fold(path), `${path} was a link to ${was.to}, and bend-guard cannot make one here`)
      }
    }
    return { isCleared, made, lost, notes }
  }

  // With what programs have put into it that the look leaves out.
  async function removeFolder(path: string): Promise<void> {
    for (const e of (await disk.list(full(path))) ?? []) if (CACHE.test(e.name)) await removeAll(disk, `${full(path)}/${e.name}`)
    await disk.remove(full(path))
  }

  async function makeFolder(path: string): Promise<void> {
    await disk.write(`${full(path)}/.bend-guard`, '')
    await disk.remove(`${full(path)}/.bend-guard`)
  }

  type Job = { key: string; path: string; t?: File; n?: Stamp; edit?: string; keep: boolean; take: boolean; put: boolean; change: Change }

  // What has to be done, for what stands there now. `before`: what stood at a path
  // before the call. `settle`: new stamps of approved content.
  async function plan(truth: Truth, before: (key: string) => Stamp | undefined, seen: Seen, brought: ReadonlyMap<string, Standing>, edits: Edits): Promise<{ jobs: Job[]; settle: Map<string, Stamp> }> {
    const jobs: Job[] = []
    const settle = new Map<string, Stamp>()
    // The edits that stand no more and are not learned either.
    const gone = new Map(edits.map(e => [fold(e.path), e] as const).filter(([key, e]) => e.stamp !== seen.get(key)?.stamp && e.stamp !== truth.files.get(key)?.stamp))
    const differ = differences(truth, seen).filter(key => !brought.has(key))
    const same = await approvedOf(differ, seen, truth)
    const stamps = await stampsAt([...same].map(key => full(seen.get(key)!.path)))
    for (const key of differ) {
      const t = truth.files.get(key)
      const n = seen.get(key)
      // What could not be put back at an earlier call is damage still.
      const b = truth.owed.has(key) ? t?.stamp : before(key)
      const todo = [...each(steps(maybe(t?.stamp), maybe(b), maybe(n?.stamp)))]
      if (todo.length === 0) continue
      const path = (n ?? t)!.path
      // Or it was put back since the look.
      if (n && same.has(key)) {
        if (stamps.get(full(path)) === n.stamp) settle.set(key, n.stamp)
        continue
      }
      const put = todo.some(s => s.$ === 'PutBack')
      jobs.push({
        edit: gone.has(key) ? copyOf(gone.get(key)!.copy, gone.get(key)!.path) : undefined,
        key,
        path,
        t,
        n: n?.stamp,
        keep: todo[0]!.$ === 'Keep' && isFile(n?.stamp),
        // What is no file, or a file where a folder was, has to go before.
        take: todo.some(s => s.$ === 'TakeAway') || (put && n !== undefined && (n.stamp === LINK || (n.stamp === FOLDER) !== (t!.stamp === FOLDER))),
        put,
        change: { path, line: lineOf(path), what: !n ? 'deleted' : t ? 'changed' : 'added', ...(t?.stamp === FOLDER || n?.stamp === FOLDER ? { isFolder: true } : {}) },
      })
    }
    // Where the approved version stands again, the edit has gone with what was put back.
    for (const [key, e] of gone) if (!jobs.some(j => j.key === key)) jobs.push({ key, path: e.path, edit: copyOf(e.copy, e.path), keep: false, take: false, put: false, change: { path: e.path, line: lineOf(e.path), what: 'changed' } })
    return { jobs, settle }
  }

  // Does it, at the place where the user's links lead. A change that fails says why.
  async function carryOut(jobs: readonly Job[], kept: string, links: ReadonlyMap<string, Link>): Promise<void> {
    const at = (j: Job): string => fileOf(j.path, links)
    const one = async (j: Job, f: (j: Job) => Promise<unknown>): Promise<void> => {
      if (!j.change.failed) await f(j).catch(e => void (j.change.failed = reason(e)))
    }
    const together = (list: readonly Job[], f: (j: Job) => Promise<unknown>): Promise<unknown> => Promise.all(list.map(j => one(j, f)))
    const inTurn = async (list: readonly Job[], f: (j: Job) => Promise<unknown>): Promise<void> => {
      for (const j of list) await one(j, f)
    }
    const deep = [...jobs].sort((a, b) => depth(b.path) - depth(a.path))
    await Promise.all(jobs.map(j => j.edit && disk.copy(j.edit, `${kept}/${EARLIER}/${j.path}`).catch(() => undefined)))
    // What is put back is copied to a place beside it first and moved there when it is
    // complete. So nothing is written through a link, or into a file that has a second name
    // which no rule protects.
    const keptOf = (j: Job): string => `${kept}/${j.path}`
    const readyOf = (j: Job): string => `${kept}/.ready/${j.path}`
    const copied = await inBulk('copy', [...jobs.filter(j => j.keep && !j.take).map((j): Way => [at(j), keptOf(j)]), ...jobs.filter(j => j.put && j.t!.copy).map((j): Way => [copyOf(j.t!.copy, j.t!.path), readyOf(j)])])
    // Only what nobody has approved. Where a folder has to be, another session can have put
    // it back since the look, and a program moves folders too.
    const taken = await inBulk('take', jobs.filter(j => j.keep && j.take && !j.t).map((j): Way => [at(j), keptOf(j)]))
    await together(jobs.filter(j => j.keep && !copied.has(keptOf(j)) && !taken.has(keptOf(j))), j =>
      (j.take ? disk.move : disk.copy)(at(j), keptOf(j)).catch(async e => {
        if (await disk.stat(at(j))) throw e // else it is gone since the look
      }),
    )
    await inTurn(deep.filter(j => j.take && !j.keep), async j => {
      // Another session can have put the file back since the look.
      if ((await stampAt(full(j.path))) === j.n) await (j.n === FOLDER ? removeFolder(j.path) : disk.remove(full(j.path)))
    })
    await inTurn(deep.filter(j => j.put && j.t!.stamp === FOLDER).reverse(), j => makeFolder(j.path))
    const back = await inBulk('move', jobs.filter(j => copied.has(readyOf(j)) && !j.change.failed).map((j): Way => [readyOf(j), at(j)]))
    await together(jobs.filter(j => j.put && j.t!.stamp !== FOLDER && !back.has(at(j))), async j => {
      const { stamp, copy, path, text = '' } = j.t!
      const to = at(j)
      if (stamp === LINK) return disk.makeLink(text, to)
      const from = copyOf(copy, path)
      if (!copy || !(await disk.stat(from))) throw new Error('there is no copy of it')
      const ready = readyOf(j)
      if (!copied.has(ready)) await disk.copy(from, ready)
      await disk.move(ready, to).catch(() =>
        // A link has come there meanwhile. Or a program holds the file open: that one is
        // written to.
        disk.remove(to).then(() => disk.move(ready, to), () => disk.copy(from, to)),
      )
    })
    await disk.chmod(new Map(jobs.flatMap(j => (j.put && j.t!.mode && !j.change.failed ? [[at(j), j.t!.mode] as const] : [])))).catch(() => undefined)
  }

  // What fails is tried once more, because another session can have been at the same
  // files just then. `brought`: what stands as git has put it. `done`: what is put right
  // already.
  async function repair(mark: string, kept: string, before: (key: string) => Stamp | undefined, seen: Seen, edits: Edits, brought: ReadonlyMap<string, Standing> = new Map(), done: readonly Change[] = []): Promise<Change[]> {
    const all = new Map(done.map(c => [fold(c.path), c]))
    const over = new Set<string>() // links that cannot be made again
    for (const isLast of [false, true]) {
      const truth = await readTruth()
      if (!truth) break
      const planned = async (): Promise<{ jobs: Job[]; settle: Map<string, Stamp> }> => {
        const { jobs, settle } = await plan(truth, before, seen, brought, isLast ? [] : edits)
        return { jobs: jobs.filter(j => !over.has(j.key)), settle }
      }
      let { jobs, settle } = await planned()
      let lost = new Set<string>()
      if (jobs.length > 0) {
        await sign(mark, { isRepairing: true })
        const cleared = await clear(truth, jobs.map(j => j.key), kept)
        lost = cleared.lost
        const { notes } = cleared
        for (const path of cleared.made) all.set(fold(path), { path, line: lineOf(path), what: 'changed' })
        if (cleared.isCleared) (seen = await look()), ({ jobs, settle } = await planned())
        await carryOut(jobs, kept, new Map([...truth.links].filter(([key]) => !lost.has(key))))
        const after = await look()
        const copies = await stampsAt(jobs.flatMap(j => (j.t?.copy ? [copyOf(j.t.copy, j.t.path)] : [])))
        const newest = await readTruth() // another session can have learned a new version meanwhile
        for (const j of jobs) {
          const why = notes.get(isUnder(j.key, notes.keys()) ?? '')
          if (why) j.change.note = why
          if (j.t?.stamp === LINK && j.change.failed) (j.change.isOver = true), over.add(j.key)
          if (j.change.failed || !j.put || !isFile(j.t!.stamp)) continue
          const stamp = after.get(j.key)?.stamp
          if (newest?.files.get(j.key)?.copy === j.t!.copy && isCopy(stamp, copies.get(copyOf(j.t!.copy, j.t!.path)))) settle.set(j.key, stamp!)
          else j.change.failed = 'it was changed again at once'
        }
      }
      for (const [key, c] of all) if (!over.has(key)) delete c.failed // unless it has failed again
      for (const j of jobs) all.set(j.key, { ...j.change, what: all.get(j.key)?.what ?? j.change.what })
      if (all.size > 0) await note(kept.slice(kept.lastIndexOf('/') + 1), 'put back', [...all.values()])
      const failed = jobs.filter(j => j.change.failed && !over.has(j.key)).map(j => j.key)
      if (settle.size > 0 || failed.length > 0 || over.size > 0 || lost.size > 0 || truth.owed.size > 0)
        await amend(t => {
          for (const [key, stamp] of settle) {
            const f = t.files.get(key)
            // Unless another session has learned a new version meanwhile.
            if (f && f.copy === truth.files.get(key)?.copy) t.files.set(key, { ...f, stamp })
          }
          for (const key of truth.owed) t.owed.delete(key)
          for (const key of failed) t.owed.add(key)
          // What stands there now is learned at the next call.
          for (const key of over) t.files.delete(key)
          for (const key of lost) t.links.delete(key)
        })
      if (failed.length === 0 || isLast) break
      seen = await look()
    }
    return worthy([...all.values()])
  }

  // ------------------------------------------------------------ open calls

  type About = { at?: number; edits?: Edits; isRepairing?: true }
  const parsedOr = (text: string | undefined): About => {
    try {
      return JSON.parse(text ?? '') as About
    } catch {
      return {} // cut off in the middle of writing it
    }
  }
  const nameOf = (mark: string): string => mark.slice(mark.lastIndexOf('/') + 1)

  // Says something about a call of this session. Not in open/, because the time of that
  // folder tells when a call begins or ends.
  async function sign(mark: string, more: About): Promise<void> {
    const m = mine.get(mark)!
    m.about = { ...m.about, ...more }
    await replace(`${folder}/about/${nameOf(mark)}`, JSON.stringify(m.about))
  }
  // The marker first: who looks in between sees that a call has ended.
  async function unmark(mark: string): Promise<void> {
    await disk.remove(mark)
    await disk.remove(`${folder}/about/${nameOf(mark)}`).catch(() => undefined)
  }

  // The markers of this session that are open, with their text, and what another call
  // of it has put back since: any of them can have been the one that did it.
  const mine = new Map<string, { text: string; about: About; meanwhile: Change[]; git?: GitBefore }>()
  const unclear = new Set<string>()
  const held = new Map<string, Edits[number]>() // the last copy that was made of an edit
  const keptOnce = new Set<string>() // files of which this session has kept a former version

  // `stale`: calls of sessions that have ended, and the time in which they ran.
  async function others(own: string): Promise<{ fresh: number; stale: { mark: string; from: number; to: number; edits: Edits }[] }> {
    const at = await now()
    let fresh = 0
    const stale: { mark: string; from: number; to: number; edits: Edits }[] = []
    for (const e of (await disk.list(`${folder}/open`)) ?? []) {
      const mark = `${folder}/open/${e.name}`
      if (mark === own) continue
      if (mine.has(mark) || at - e.mtimeMs < STALE) fresh++
      else {
        const { at: from = 0, edits = [] } = { ...parsedOr(await disk.read(mark)), ...parsedOr(await disk.read(`${folder}/about/${e.name}`)) }
        stale.push({ mark, from, to: e.mtimeMs + STALE, edits })
      }
    }
    return { fresh, stale }
  }

  // What git has done in a call. `brought`: what stands now as git has put it. `done`: what
  // something has changed after git had put it there, and git has checked out again.
  async function askGit(open: Open, truth: Truth | undefined, differ: readonly string[], seen: Seen, kept: string): Promise<{ brought: Map<string, Standing>; done: Change[]; conflicts: Set<string>; isSilent: boolean }> {
    const links = truth?.links ?? new Map<string, Link>()
    const still = new Map([...links].filter(([key]) => seen.links.has(key))) // else something else stands there now
    const keys = new Map<Changed, string>()
    const same = open.git ? await approvedOf(differ, seen, truth) : new Set()
    for (const key of differ) {
      const [t, n] = [truth?.files.get(key), seen.get(key)]
      const { path, stamp } = (n ?? t)!
      if (stamp !== FOLDER && !same.has(key)) keys.set({ file: fileOf(path, still), isThere: n !== undefined, isLink: stamp === LINK, ...approvedAt(truth, key) }, key)
    }
    // Where the user's links lead, a file has the path of the link in the truth.
    const pathOf = (file: string): string | undefined => {
      if (isUnderFull(file)) return fold(file.slice(full('').length))
      const [key, { to }] = [...links].find(([, l]) => fold(`${file}/`).startsWith(fold(`${l.to}/`))) ?? ['', { to: '' }]
      return key && `${key}${fold(file.slice(to.length))}`
    }
    const former = open.git && (await calls()) !== open.calls ? await formerSince(open.git.at) : undefined
    const approved = (file: string) => ({ ...approvedAt(truth, pathOf(file) ?? ''), former: former?.get(pathOf(file) ?? '') })
    const folders = new Map(differ.flatMap(k => ((seen.get(k) ?? truth?.files.get(k))!.stamp === FOLDER ? [[fileOf((seen.get(k) ?? truth!.files.get(k)!).path, still), k] as const] : [])))
    const judged = open.git ? await git!.after([...keys.keys()], [...folders.keys()], open.git, homesOf(seen, still), placesOf(links), approved) : undefined
    const spelled = (file: string): string => truth?.files.get(pathOf(file) ?? '')?.path ?? (isUnderFull(file) ? file.slice(full('').length) : file)
    open.commits = (judged?.commits ?? []).map(c => ({ ...c, files: c.files.map(spelled) }))
    open.unstaged = (judged?.unstaged ?? []).map(spelled)
    const brought = new Map([...(judged?.taken ?? [])].map(([f, how]) => [keys.get(f)!, how]))
    const done: Change[] = []
    for (const { files, checkOut } of judged?.meant ?? []) {
      await sign(open.mark, { isRepairing: true })
      const those = files.map(f => keys.get(f)!)
      await copyAll(those.flatMap((k): Way[] => (isFile(seen.get(k)?.stamp) ? [[full(seen.get(k)!.path), `${kept}/${seen.get(k)!.path}`]] : [])))
      // Where it fails, the approved version comes back.
      for (const [f, how] of await checkOut().catch(() => new Map<Changed, Standing>())) {
        const key = keys.get(f)!
        const [t, n] = [truth?.files.get(key), seen.get(key)]
        brought.set(key, how)
        done.push({ path: (n ?? t)!.path, line: lineOf((n ?? t)!.path), what: !n ? 'deleted' : t ? 'changed' : 'added' })
      }
    }
    for (const folder of judged?.submodules ?? []) brought.set(folders.get(folder)!, { id: '', isLoose: false })
    // The folders that these files are in came with them.
    const above = new Set([...brought.keys()].flatMap(wayTo))
    for (const k of differ) if (above.has(k) && (seen.get(k) ?? truth?.files.get(k))?.stamp === FOLDER) brought.set(k, { id: '', isLoose: false })
    return { brought, done, conflicts: new Set([...keys].filter(([f]) => judged?.conflicts.has(f.file)).map(([, key]) => key)), isSilent: judged?.isSilent === true }
  }

  const isUnderFull = (file: string): boolean => fold(file).startsWith(fold(full('')))
  const approvedAt = (truth: Truth | undefined, key: string): { id?: string; copy?: string; isLoose: boolean } => {
    const t = truth?.files.get(key)
    if (!t || t.stamp === FOLDER) return { id: '', isLoose: truth?.gone.has(key) === true }
    return { id: t.id, copy: t.copy ? copyOf(t.copy, t.path) : undefined, isLoose: t.isLoose === true }
  }

  // Asks git for its numbers of approved versions that have none, because their repository
  // is newer than the copies. Once for the same repositories: `tops`.
  let numbered = ''
  async function numberAll(tops: string, seen: Seen): Promise<void> {
    if (tops === numbered) return
    numbered = tops
    const truth = await readTruth()
    const keys = [...(truth?.files ?? [])].filter(([key, f]) => f.id === undefined && f.stamp !== FOLDER && f.stamp === seen.get(key)?.stamp).map(([key]) => key)
    if (keys.length === 0) return
    const standing = await standings(keys, seen, truth, truth!.links)
    await amend(t => {
      for (const key of keys) {
        const f = t.files.get(key)
        if (f?.stamp === seen.get(key)!.stamp) t.files.set(key, { ...f, ...standing.get(key) })
      }
    })
  }

  // A call has run that could not be looked at.
  let isBlind = false

  // Whether any call is putting something back just now.
  const isRepairing = async (): Promise<boolean> => (await Promise.all(((await disk.list(`${folder}/open`)) ?? []).map(async e => parsedOr(await disk.read(`${folder}/about/${e.name}`)).isRepairing))).some(Boolean)

  // Changes when a call begins or ends, in any session.
  const calls = async (): Promise<number | undefined> => (await disk.stat(`${folder}/open`))?.mtimeMs

  async function start(mark: string, at: number): Promise<Open> {
    const quiet = await calls()
    const { fresh, stale } = await others(mark)
    let seen = await look()
    const truth = await readTruth()
    const differ = differences(truth, seen)
    const state = (mine.get(mark)!.git = await git?.before(homesOf(seen, truth?.links ?? new Map()), at))
    const out: Open = { mark, isKnown: truth !== undefined, git: state, calls: quiet, before: seen, edits: [], repaired: [], learned: [], uncovered: [], unclear: [], commits: [], unstaged: [], conflicts: [] }
    const left = stale.flatMap(s => s.edits)
    if (truth && (left.length > 0 || differ.some(k => isBlind || stale.length > 0 || truth.owed.has(k)))) {
      // Was it a call that was cut off? A file says when it was changed. What is gone,
      // what is no file or behind a new link, and what is older than the approved version,
      // as from an archive, does not say it, and counts as damage.
      const links = newLinks(seen, truth)
      const isDamage = (k: string): boolean => {
        const n = seen.get(k)?.stamp
        const t = truth.files.get(k)?.stamp
        return isBlind || stale.some(s => !isFile(n) || (timeOf(n) >= s.from && timeOf(n) <= s.to) || (isFile(t) && timeOf(n) < timeOf(t)) || isUnder(k, links))
      }
      const now = seen
      out.repaired = await repair(mark, `${folder}/changed/${await stampNow()}`, k => (isDamage(k) ? truth.files.get(k)?.stamp : now.get(k)?.stamp), now, left)
      seen = out.before = await look()
    }
    const t = await readTruth()
    const rest = differences(t, seen).filter(k => !t?.owed.has(k))
    // The user can also put a link where a folder was, with the same files behind it.
    const isLinked = newLinks(seen, t).length > 0 || ways(areas.map(a => a.key)).some(p => t?.links.has(fold(p)) && !seen.links.has(fold(p)))
    const learned = fresh === 0 && (rest.length > 0 || isLinked) ? await learn(rest, seen, { isSure: async () => (await calls()) === quiet }) : undefined
    if (learned) Object.assign(out, learned)
    else if (rest.length > 0) {
      // Edits of the user, perhaps, that this call may overwrite.
      const edits = rest.map(k => seen.get(k)).filter(n => n !== undefined && isFile(n.stamp)) as Version[]
      const isHeld = (n: Version): boolean => held.get(fold(n.path))?.stamp === n.stamp
      for (const [key, copy] of await copiesOf(edits.filter(n => !isHeld(n)))) held.set(key, { ...seen.get(key)!, copy })
      out.edits = edits.filter(isHeld).map(n => held.get(fold(n.path))!)
      await sign(mark, { edits: out.edits })
    }
    await numberAll([...(state?.trees.keys() ?? [])].join('\n'), seen)
    for (const s of seen.values()) if (s.stamp === CLOSED) out.uncovered.push(s.path)
    for (const s of stale) await unmark(s.mark).catch(() => undefined)
    isBlind = false
    return out
  }

  // Nobody has to wait for this but the next call.
  let closing: Promise<unknown> = Promise.resolve()
  function close(mark: string): void {
    const state = mine.get(mark)?.git
    if (state) git!.release(state)
    mine.delete(mark)
    closing = Promise.all([closing, unmark(mark).catch(() => void left.add(mark))])
  }
  const left = new Set<string>() // markers that could not be removed: the user had stopped the call

  // What was put back or replaced, the latest first; the last of it, or all `since` a time.
  async function history(since?: string): Promise<{ time: string; how: string; changes: Change[] }[]> {
    const times = ((await disk.list(`${folder}/changed`)) ?? []).filter(e => e.kind === 'dir').map(e => e.name).sort().reverse()
    const all = await Promise.all((since === undefined ? times.slice(0, 20) : times.filter(time => time >= since)).map(async time => {
      try {
        return { time, ...(JSON.parse((await disk.read(`${folder}/changed/${time}/what.json`)) ?? '') as { how: string; changes: Change[] }) }
      } catch {
        return undefined
      }
    }))
    return all.filter(x => x !== undefined)
  }

  // Git's numbers of what was approved at some time since then and is not any more, by path:
  // the user or git has replaced it.
  async function formerSince(at: number): Promise<Map<string, Set<string>>> {
    const ids = new Map<string, Set<string>>()
    const all = (await history(isoOf(at))).filter(h => h.how === 'learned' || h.how === 'brought').flatMap(h => h.changes)
    for (const { path, id } of all) if (id) ids.set(fold(path), (ids.get(fold(path)) ?? new Set()).add(id))
    return ids
  }

  return {
    // Before a call. What the user has changed since the last one is learned; what a
    // call left behind whose session has ended is repaired. `isStopped`: whether the user
    // has stopped the call; then nothing on the disk answers any more.
    before: (isStopped: () => boolean = () => false): Promise<Open> =>
      alone(async () => {
        await closing
        for (const mark of left) await unmark(mark).catch(() => undefined)
        left.clear()
        touched.clear()
        const at = await now()
        const mark = `${folder}/open/${session}-${++count}.json`
        const text = JSON.stringify({ at })
        try {
          await disk.write(mark, text)
          mine.set(mark, { text, about: {}, meanwhile: [] })
          const open = await start(mark, at)
          if (isStopped()) throw new Error(STOPPED)
          return open
        } catch (e) {
          isBlind ||= !isStopped()
          close(mark)
          throw e
        }
      }),

    // After it. When it is stopped in the middle, it can be done once more.
    after: (open: Open, isStopped: () => boolean = () => false): Promise<Change[]> =>
      alone(async () => {
        let isOver = true
        try {
          if (isTree && !(await disk.stat(root))) return [] // `git worktree remove`
          touched.clear()
          let seen = await look()
          const truth = await readTruth()
          if (isStopped()) throw new Error(STOPPED)
          if (!truth) {
            if (!open.isKnown) return [] // another session is making the first copies
            throw new Error('the copies of the protected files were deleted, so nothing could be put back. New ones are made before the next command')
          }
          const meanwhile = mine.get(open.mark)?.meanwhile ?? []
          const all = differences(truth, seen)
          // Nearly always.
          const isQuiet = all.length === 0 && open.edits.length === 0 && truth.owed.size === 0
          if (isQuiet && !(open.git && (await git!.hasMoved(open.git)))) return meanwhile
          // Only a file shows by its time that it is the one from before the call. What
          // was gone, or behind a new link, can have been put right by another call and be
          // like that again.
          const isSteady = !(await isRepairing()) && (await calls()) === open.calls // in this order
          const links = newLinks(open.before, truth)
          const before = (k: string): Stamp | undefined => {
            const b = open.before.get(k)?.stamp
            return isSteady || (isFile(b) && !isUnder(k, links)) ? b : (truth?.files.get(k)?.stamp ?? b)
          }
          const differ = all.filter(k => seen.get(k)?.stamp !== before(k))
          // In the middle of a checkout by a call that goes on. That one settles it.
          if (differ.length > 0 && open.git && (await others(open.mark)).fresh > 0 && (await git!.isBusy(open.git))) return meanwhile

          const kept = `${folder}/changed/${await stampNow()}`
          const { brought, done, conflicts, isSilent } = await askGit(open, truth, differ, seen, kept)
          if (done.length > 0) seen = await look()
          open.unclear = all.filter(k => !differ.includes(k) && !truth?.owed.has(k)).map(k => (seen.get(k) ?? truth!.files.get(k))!.path).filter(p => !open.uncovered.includes(p))
          for (const p of open.unclear) unclear.add(fold(p))
          const changes = await repair(open.mark, kept, before, seen, open.edits, brought, done)
          if (isSilent) for (const c of changes) c.note ??= 'git gave no answer, so this is undone also if git has brought it'
          for (const c of changes) if (all.includes(fold(c.path)) && open.before.get(fold(c.path))?.stamp === seen.get(fold(c.path))?.stamp) c.isOlder = true
          if (brought.size > 0) await learn([...brought.keys()], seen, { fromGit: brought })
          if (isStopped()) throw new Error(STOPPED)
          open.conflicts = changes.map(c => c.path).filter(p => conflicts.has(fold(p)))
          for (const [mark, m] of mine) if (mark !== open.mark) m.meanwhile.push(...changes)
          return [...changes, ...meanwhile.filter(m => !changes.some(c => c.path === m.path))]
        } catch (e) {
          isOver = !isStopped()
          isBlind ||= isOver
          throw e
        } finally {
          if (isOver) close(open.mark)
        }
      }),

    // The rules were switched off while it ran.
    leave: (open: Open): Promise<void> => alone(async () => close(open.mark)),

    // At the end of a session.
    end: (): Promise<unknown> => alone(async () => closing),

    // Says that the open calls of this session are still running.
    beat: async (): Promise<void> => {
      for (const [mark, { text }] of mine) {
        // A computer that has slept looks like a session that has died, and another one
        // removes the marker.
        await disk.write(mark, text, (await disk.stat(mark))?.version ?? 0).catch(() => undefined)
        // Unless the call has ended just now.
        if (!mine.has(mark)) await disk.remove(mark).catch(() => undefined)
      }
    },

    history,

    // All that stands there now is approved.
    adopt: (): Promise<{ files: Stamp[]; uncovered: string[] }> =>
      alone(async () => {
        const seen = await look()
        const { uncovered } = (await learn(differences(await readTruth(), seen), seen))!
        return { files: [...seen.values()].map(s => s.stamp).filter(isFile), uncovered }
      }),

    // The user says that what was unclear is their own edit.
    take: (): Promise<string[]> =>
      alone(async () => {
        const seen = await look()
        const truth = await readTruth()
        const keys = differences(truth, seen).filter(k => unclear.has(k))
        unclear.clear()
        await learn(keys, seen)
        return keys.map(k => (seen.get(k) ?? truth!.files.get(k))!.path)
      }),

    // The user wants what was put back last as it was changed: it goes there again and
    // becomes the truth. When a call has written over an edit of theirs, it is that edit.
    // What they have changed since stays.
    keep: (): Promise<Change[]> =>
      alone(async () => {
        const last = (await history()).find(h => h.how === 'put back')
        if (!last) return []
        const from = `${folder}/changed/${last.time}`
        const [seen, truth] = [await look(), await readTruth()]
        const done = last.changes.map(({ failed: _, ...c }): Change => c)
        const one = async (c: Change, f: (to: string, version: string) => Promise<unknown>): Promise<void> => {
          if (!c.failed) await f(fileOf(c.path, truth?.links ?? new Map()), versions.get(c)!).catch(e => void (c.failed = reason(e)))
        }
        // The file that was replaced, or nothing: then it was a folder, or deleted.
        const versions = new Map(await Promise.all(done.map(async c => {
          const edit = `${from}/${EARLIER}/${c.path}`
          const all = [edit, ...(c.what === 'deleted' ? [] : [`${from}/${c.path}`])]
          const isThere = await Promise.all(all.map(async f => (await disk.stat(f))?.kind === 'file'))
          return [c, all[isThere.indexOf(true)] ?? ''] as const
        })))
        const isGone = (c: Change): boolean => c.what === 'deleted' && !versions.get(c)
        for (const c of done) if (truth?.files.get(fold(c.path))?.stamp !== seen.get(fold(c.path))?.stamp) c.failed = 'it was changed since, and stays as it is now'
        // What is in a folder before the folder itself, and then the other way round.
        const fromTop = [...done].sort((a, b) => depth(a.path) - depth(b.path))
        for (const c of [...fromTop].reverse()) await one(c, async (to, version) => {
          const now = seen.get(fold(c.path))?.stamp
          if (now && (isGone(c) || (now === FOLDER) !== !version)) await disk.remove(to)
        })
        for (const c of fromTop) await one(c, async (to, version) => (version ? disk.copy(version, to) : isGone(c) || makeFolder(c.path)))
        const now = await look()
        await learn(differences(await readTruth(), now).filter(k => done.some(d => !d.failed && fold(d.path) === k)), now)
        await note(last.time, 'kept', last.changes)
        return worthy(done)
      }),

    look: (): Promise<Seen> => alone(() => look()),

    // The line of the rules that a path is about.
    lineOf,
  }
}
