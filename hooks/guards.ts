// bend-guard: which rules hold for a call, and where. The approvals stand in
// approved.json, which all sessions share. A project counts in its own folder and in
// each worktree of its repository.

import { type Around, bendList } from './call.ts'
import { type Repository, type RunGit, makeGit, repositoryOf, topsOf } from './git.ts'
import { bendRules, holds, readApproved, rootOf, slugOf, zones } from './rules.ts'
import { type Checker, type Disk, type Project, type Rule, removeAll } from './types.ts'
import { type Known, isEmpty, learn } from './wall.ts'
import { type Watch, copiesIn, makeWatch } from './watch.ts'

export type Guard = {
  project: Project
  root: string // the project's folder, or a worktree of it
  rules: Rule[]
  isOn: boolean
  around: Omit<Around, 'cwd'>
  watch: Watch
  secrets: string[]
  known: Known // what stands in them
  seen: string // the versions of the files that `known` was made from
  unread: string[] // those of them that could not be read
}

type Session = {
  disk: Disk
  steps: Checker['Repair.steps']
  own: string // bend-guard's folder
  home: string
  isWindows: boolean
  id: string
  now: () => Promise<number>
  git: RunGit
}

const RULES = 'BEND_RULES.md'
const DAY = 86_400_000
const KEPT_DAYS = 30
const EXAMPLE = /(^|[._-])(example|sample|template|dist|defaults)([._-]|$)/i

export const slashes = (path: string): string => path.replace(/\\/g, '/').replace(/(.)\/+$/, '$1')
const up = (path: string): string => path.slice(0, path.lastIndexOf('/'))

export type Guards = ReturnType<typeof makeGuards>

export function makeGuards({ disk, steps, own, home, isWindows, id, now, git }: Session) {
  const file = `${own}/approved.json`
  let approved: Project[] = []
  let good: string | undefined // approved.json as bend-guard has written it
  let version: number | undefined
  let fault = ''
  let guards = new Map<string, Guard>()
  const watches = new Set<Watch>()
  const repositories = makeGit(disk, isWindows, git, { spare: `${own}/git-hooks/${id}-spare`, refused: shared => `${own}/kept/${slugOf(shared)}/refused.txt` })
  const homes = new Map<string, Repository>() // of the projects, by root

  // ---------------------------------------------------------- the approvals

  // Reads approved.json again when it has changed. Only bend-guard writes it, and it
  // puts a seal in. What anything else has made of it is put back: true.
  async function refresh(): Promise<boolean> {
    const at = (await disk.stat(file))?.version ?? 0
    if (at === version) return false
    const text = await disk.read(file)
    const r = readApproved(text)
    if (good !== undefined && (text === undefined || r.fault !== undefined)) {
      // When another session is in the middle of writing it, this waits and then misses.
      const isDone = await disk.write(file, good, at)
      return (await refresh()) || isDone
    }
    version = at
    if (!r.fault) good = text
    fault = r.fault ?? ''
    approved = r.projects
    // A call that began before that is not judged any more, also when they are on again.
    for (const g of guards.values()) if (!isInForce(g)) g.isOn = false
    const isSame = (g: Guard) => approved.some(p => JSON.stringify(p) === JSON.stringify(g.project))
    guards = new Map([...guards].filter(([, g]) => isSame(g)))
    return false
  }

  const isInForce = (g: Guard): boolean => approved.some(p => slugOf(p.root) === slugOf(g.project.root) && p.mode === 'on')

  // ------------------------------------------------------------- the places

  // The projects that a folder is in, the innermost first. In another work tree of its
  // repository a project counts at the same place, and where it was approved too.
  async function placesOf(folder: string): Promise<{ project: Project; root: string }[]> {
    const inside = <T extends { root: string }>(places: readonly T[]): T[] => places.filter(p => holds(p.root, folder)).sort((a, b) => b.root.length - a.root.length)
    const here = inside(approved).map(project => ({ project, root: project.root }))
    const tree = await repositoryOf(disk, folder)
    if (!tree || !(await disk.stat(`${tree.shared}/worktrees`))) return here
    const there = await Promise.all(approved.map(async p => {
      const home = homes.get(p.root) ?? (await repositoryOf(disk, p.root))
      if (home) homes.set(p.root, home)
      const isOther = home && slugOf(home.shared) === slugOf(tree.shared) && slugOf(home.top) !== slugOf(tree.top) && p.root.length >= home.top.length
      return isOther ? [{ project: p, root: tree.top + p.root.slice(home.top.length) }] : []
    }))
    return [...here, ...inside(there.flat()).flatMap(p => [{ project: p.project, root: p.project.root }, p])]
  }

  // The work trees beside it that a command names.
  async function named(folder: string, command: string): Promise<string[]> {
    const tree = await repositoryOf(disk, folder)
    return tree ? (await topsOf(disk, tree.shared)).filter(top => top !== tree.top && command.includes(top.slice(top.lastIndexOf('/') + 1))) : []
  }

  function guardOf({ project, root }: { project: Project; root: string }): Guard {
    const slug = slugOf(root)
    const there = guards.get(slug)
    if (there) return there
    const all = zones(project.lines)
    const watch = makeWatch({
      disk,
      steps,
      root,
      isTree: slugOf(project.root) !== slug,
      folder: `${own}/kept/${slug}`,
      zones: [{ path: RULES, line: 0 }, ...all],
      isWindows,
      session: id,
      now,
      git: repositories,
    })
    watches.add(watch)
    const guard: Guard = {
      project,
      root,
      rules: project.lines.flatMap(l => l.rules),
      isOn: project.mode === 'on',
      around: { root, home, state: own, rules: bendList(bendRules(project.lines)) },
      watch,
      secrets: all.filter(z => z.isSecret).map(z => `${root.replace(/\/$/, '')}/${z.path}`),
      known: learn([]),
      seen: '',
      unread: [],
    }
    guards.set(slug, guard)
    return guard
  }

  // ------------------------------------------------- what may not be read

  // Links are followed, but not without end: they can lead in a circle.
  async function filesIn(path: string, links = 0): Promise<{ path: string; version: string }[]> {
    const entries = await disk.list(path)
    if (!entries) {
      const s = await disk.stat(path)
      return s?.kind === 'file' ? [{ path, version: `${s.size}-${s.mtimeMs}` }] : []
    }
    return (await Promise.all(entries.map(e => (e.kind === 'file' ? [{ path: `${path}/${e.name}`, version: `${e.size}-${e.mtimeMs}` }] : e.isLink && links === 3 ? [] : filesIn(`${path}/${e.name}`, links + (e.isLink ? 1 : 0)))))).flat()
  }

  // An example that a secret file was made from, such as .env.example, is public: beside
  // it or at the top of the project, and not itself under a no-read rule.
  async function examplesOf({ root, secrets }: Guard): Promise<{ path: string; version: string; isPublic: true }[]> {
    const near = await Promise.all([...new Set([root.replace(/\/$/, ''), ...secrets.map(up)])].map(async folder => ((await disk.list(folder || '/')) ?? []).map(e => ({ ...e, path: `${folder}/${e.name}` }))))
    const isSecret = (path: string): boolean => secrets.some(s => `${path}/`.toLowerCase().startsWith(`${s}/`.toLowerCase()))
    return near.flat().filter(e => e.kind === 'file' && EXAMPLE.test(e.name) && !isSecret(e.path)).map(e => ({ path: e.path, version: `${e.size}-${e.mtimeMs}`, isPublic: true }))
  }

  // Looked at before every call: a key can be written into .env at any time.
  async function readSecrets(g: Guard): Promise<void> {
    if (g.secrets.length === 0) return
    const [secret, examples] = await Promise.all([Promise.all(g.secrets.map(s => filesIn(s))), examplesOf(g)])
    const files: { path: string; version: string; isPublic?: true }[] = [...secret.flat(), ...examples]
    const seen = files.map(f => `${f.path} ${f.version}`).sort().join('\n')
    if (seen === g.seen) return
    g.unread = []
    g.known = learn(await Promise.all(files.map(async f => {
      const name = f.path.slice(g.root.replace(/\/$/, '').length + 1)
      const text = await disk.read(f.path)
      if (text === undefined) g.unread.push(name)
      const base64 = /[\0\uFFFD]/.test(text ?? '') ? await disk.bytes(f.path) : undefined
      return { name, text: text ?? '', ...(base64 ? { base64 } : {}), ...(f.isPublic ? { isPublic: true } : {}) }
    })))
    g.seen = seen
  }

  return {
    refresh,

    // The guards of a call that works in these folders, the first folder's first, and
    // of the worktrees that its command names.
    at: async (folders: readonly string[], command = ''): Promise<Guard[]> => {
      await refresh().catch(() => false) // then what was read last holds
      const found = new Set<Guard>()
      const more = approved.length > 0 && command ? (await Promise.all([...new Set(folders)].map(f => named(f, command)))).flat() : []
      for (const folder of new Set([...folders, ...more])) for (const place of await placesOf(folder)) found.add(guardOf(place))
      return [...found]
    },

    // Whether the rules of this project are in force now, as far as was read last.
    isOn: (g: Guard): boolean => g.isOn && isInForce(g),

    readSecrets,

    fault: (): string => fault,

    hasSecrets: (): boolean => [...guards.values()].some(g => g.isOn && !isEmpty(g.known)),

    // Whether any rule asks the user first.
    hasAsks: (): boolean => [...guards.values()].some(g => g.isOn && g.rules.some(r => r.kind === 'AskInstall' || r.kind === 'AskNewFolder')),

    // At the end of a session. `hooks`: its folder for git.
    end: async (hooks?: string): Promise<void> => {
      await Promise.all([...watches].map(w => w.end()))
      await Promise.all([repositories.end(), hooks && removeAll(disk, hooks).catch(() => undefined)])
    },

    beat: (): void => void [...watches].forEach(w => void w.beat()),

    // Removes what was replaced a month ago, the copies of worktrees that are gone, and
    // what is left of sessions that were cut off and of copies that nothing names any more.
    tidy: async (): Promise<void> => {
      const at = await now()
      for (const { name } of (await disk.list(`${own}/git-hooks`)) ?? []) if (at - ((await disk.stat(`${own}/git-hooks/${name}`))?.mtimeMs ?? at) > KEPT_DAYS * DAY) await removeAll(disk, `${own}/git-hooks/${name}`)
      for (const { name: slug } of (await disk.list(`${own}/kept`)) ?? []) {
        const folder = `${own}/kept/${slug}`
        const root = rootOf(slug)
        if (!approved.some(p => slugOf(p.root) === slug) && !(await disk.stat(root))) {
          await removeAll(disk, folder)
          continue
        }
        // A version that was replaced by a newer one still lies among the copies.
        const current = copiesIn(await disk.read(`${folder}/truth.json`))
        const used = new Set(current)
        for (const { name } of (await disk.list(`${folder}/changed`)) ?? []) {
          const copies = copiesIn(await disk.read(`${folder}/changed/${name}/what.json`)) ?? []
          if (at - Date.parse(name.slice(0, 10)) <= KEPT_DAYS * DAY) copies.forEach(c => used.add(c))
          else {
            for (const c of copies) if (current && !used.has(c)) await disk.remove(`${folder}/${c}`).catch(() => undefined)
            await removeAll(disk, `${folder}/changed/${name}`)
          }
        }
        const open = new Set(((await disk.list(`${folder}/open`)) ?? []).map(e => e.name))
        for (const { name } of (await disk.list(`${folder}/about`)) ?? []) if (!open.has(name)) await disk.remove(`${folder}/about/${name}`).catch(() => undefined)
        const folders = new Set([...used].map(c => c.split('/')[1]))
        // Such a name begins with its time.
        for (const { name } of (current && (await disk.list(`${folder}/files`))) ?? []) if (!folders.has(name) && at - parseInt(name, 36) > KEPT_DAYS * DAY) await removeAll(disk, `${folder}/files/${name}`)
      }
    },
  }
}
