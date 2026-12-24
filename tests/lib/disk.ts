// A disk in memory that behaves like the real one: times, versions, folders that
// have to be empty, files that somebody holds. Paths have forward slashes.
import { type Disk, type Entry, PART } from '../../hooks/types.ts'

type Node = { kind: 'file' | 'dir' | 'link'; text: string; mtimeMs: number; version: number; mode: string }

export type Memory = Disk & {
  at: { now: number }
  // Set up and look, past all faults. `put` makes the folders above.
  put: (path: string, text: string, mtimeMs?: number) => void
  link: (path: string, to?: string) => void // to nowhere, if not said
  get: (path: string) => string | undefined
  rm: (path: string) => void // with all that is in it
  all: (folder: string) => Record<string, string>
  held: Set<string> // files that nobody can write, move or remove now
  secret: Set<string> // files and folders that nobody can read now
  fixed: Set<string> // files that nobody can write to, only replace
}

const parent = (path: string): string => path.slice(0, path.lastIndexOf('/'))
const code = (c: string, path: string): Error => Object.assign(new Error(`${c}: ${path}`), { code: c })

export function memory(files: Record<string, string> = {}, isWindows = true): Memory {
  const key = (p: string) => (isWindows ? p.toLowerCase() : p)
  const nodes = new Map<string, Node & { path: string }>()
  const at = { now: 1_767_000_000_000 }
  let version = 1
  const held = new Set<string>()
  const secret = new Set<string>()
  const fixed = new Set<string>()
  // Where a path is when the links on the way are followed, itself not. Nothing: one
  // of them leads nowhere.
  const placed = (path: string): string | undefined => {
    const up = parent(path)
    if (!up.includes('/')) return path
    const at = placed(up)
    const n = at === undefined ? undefined : nodes.get(key(at))
    if (n?.kind === 'link') return n.text ? placed(n.text + path.slice(up.length)) : undefined
    return at === undefined ? undefined : at + path.slice(up.length)
  }
  const node = (path: string): (Node & { path: string }) | undefined => {
    const at = placed(path)
    return at === undefined ? undefined : nodes.get(key(at))
  }
  // What stands there when a link there is followed too.
  const followed = (path: string): (Node & { path: string }) | undefined => {
    const n = node(path)
    return n?.kind === 'link' ? (n.text ? followed(n.text) : undefined) : n
  }
  // The time of a folder changes when a name in it comes or goes.
  const touch = (folder: string): void => {
    const n = nodes.get(key(folder))
    if (n?.kind === 'dir') n.mtimeMs = ++version
  }
  // `others`: whether others may read what is made new.
  const set = (path: string, kind: Node['kind'], text: string, others: boolean, mtimeMs = at.now + 0.25): void => {
    const up = parent(path)
    if (nodes.get(key(up))?.kind === 'file') throw code('ENOTDIR', path)
    if (up && up !== path && !/^[A-Za-z]:$/.test(up) && !nodes.has(key(up))) set(up, 'dir', '', others)
    if (!nodes.has(key(path))) touch(up)
    const { path: spelled = path, mode = `${kind === 'dir' ? 7 : 6}${others ? (kind === 'dir' ? '55' : '44') : '00'}` } = nodes.get(key(path)) ?? {}
    nodes.set(key(path), { path: spelled, kind, text, mtimeMs, version: ++version, mode })
  }
  // A file is written where the links lead.
  const store = (path: string, text: string, others: boolean, mtimeMs?: number): void => {
    const at = followed(path)?.path ?? placed(path)
    if (at === undefined) throw code('ENOENT', path)
    set(at, 'file', text, others, mtimeMs)
  }
  const below = (folder: string) => [...nodes.values()].filter(n => key(n.path).startsWith(`${key(folder)}/`))
  const free = (path: string): void => {
    if (held.has(path)) throw code('EBUSY', path)
  }
  const file = (path: string): Node & { path: string } => {
    const n = followed(path)
    if (!n || n.kind !== 'file') throw code('ENOENT', path)
    if (secret.has(path)) throw code('EACCES', path)
    return n
  }
  const entry = (n: Node): Omit<Entry, 'name'> => ({ kind: n.kind === 'link' ? 'other' : n.kind, size: n.kind === 'file' ? n.text.length : 0, mtimeMs: n.kind === 'file' ? n.mtimeMs : 0, isLink: n.kind === 'link' })
  const m: Memory = {
    at,
    held,
    secret,
    fixed,
    put: (path, text, mtimeMs) => {
      if (followed(path)?.kind === 'dir') m.rm(followed(path)!.path)
      store(path, text, true, mtimeMs)
    },
    link: (path, to = '') => set(placed(path) ?? path, 'link', to, true),
    get: path => node(path)?.text,
    rm: path => {
      const n = node(path)
      if (!n) return
      for (const b of below(n.path)) nodes.delete(key(b.path))
      nodes.delete(key(n.path))
    },
    all: folder => Object.fromEntries(below(folder).map(n => [n.path.slice(folder.length + 1), n.kind === 'file' ? n.text : `<${n.kind}>`])),
    read: async path => {
      const n = followed(path)
      return n?.kind === 'file' && !secret.has(path) ? n.text : undefined
    },
    bytes: async (path, from = 0) => {
      const n = followed(path)
      return n?.kind === 'file' && !secret.has(path) ? btoa(unescape(encodeURIComponent(n.text)).slice(from, from + PART)) : undefined
    },
    list: async folder => {
      const n = followed(folder)
      if (n?.kind !== 'dir' || secret.has(folder)) return undefined
      return below(n.path).filter(b => !key(b.path).slice(key(n.path).length + 1).includes('/')).map(b => ({ name: b.path.slice(n.path.length + 1), ...entry(b) }))
    },
    stat: async path => {
      const n = node(path)
      return n && { ...entry(followed(path) ?? n), ...(n.kind === 'dir' ? { mtimeMs: n.mtimeMs } : {}), isLink: n.kind === 'link', version: n.version }
    },
    real: async path => followed(path)?.path,
    write: async (path, text, ifVersion) => {
      if (ifVersion !== undefined && ifVersion !== (node(path)?.version ?? 0)) return false
      free(path)
      store(path, text, false)
      return true
    },
    copy: async (from, to) => {
      const n = file(from)
      free(to)
      if (followed(to)?.kind === 'dir') throw code('EISDIR', to)
      if (fixed.has(to)) throw code('EACCES', to)
      // The system gives a time back only to the thousandth.
      store(to, n.text, false, Math.round(n.mtimeMs * 1000) / 1000)
    },
    clone: async (from, to) => {
      for (const f of below(node(from)!.path)) if (f.kind === 'file' && !secret.has(f.path)) store(to + f.path.slice(node(from)!.path.length), f.text, false, f.mtimeMs)
    },
    clear: async folder => {
      for (const n of below(node(folder)!.path)) free(n.path)
      m.rm(folder)
    },
    few: 1,
    inBulk: async (how, folders) => {
      for (const { from, to, names } of folders) for (const name of names) await m[how === 'copy' ? 'copy' : 'move'](`${from}/${name}`, `${to}/${name}`).catch(() => undefined)
    },
    move: async (from, to) => {
      const n = file(from)
      const over = node(to)
      if (node(from) !== n || (over && over.kind !== 'file')) throw code('ELOOP', from) // a link is not moved, nor replaced
      free(from)
      free(to)
      // One step: where it cannot stand, nothing has moved.
      const place = over?.path ?? placed(to) ?? to
      set(place, 'file', n.text, false, n.mtimeMs)
      nodes.get(key(place))!.mode = n.mode
      nodes.delete(key(n.path))
      touch(parent(n.path))
      touch(parent(place))
      fixed.delete(to)
    },
    remove: async path => {
      const n = node(path)
      if (!n) throw code('ENOENT', path)
      free(path)
      if (below(n.path).length > 0) throw code('ENOTEMPTY', path)
      nodes.delete(key(n.path))
      fixed.delete(path)
      touch(parent(n.path))
    },
    linksIn: async paths => new Map(paths.flatMap(p => (node(p)?.kind === 'link' ? [[p, node(p)!.text] as const] : []))),
    makeLink: async (text, path) => {
      if (isWindows) throw new Error('it was a link, and bend-guard cannot make one here')
      if (node(path)) throw code('EEXIST', path)
      set(placed(path) ?? path, 'link', text, true)
    },
    modes: async paths => new Map(paths.flatMap(p => (followed(p) ? [[p, followed(p)!.mode] as const] : []))),
    chmod: async modes => {
      for (const [path, mode] of modes) Object.assign(followed(path) ?? {}, { mode })
    },
  }
  for (const [p, t] of Object.entries(files)) m.put(p, t)
  return m
}

// The same disk for several at once: each operation waits for its turn. One goes on
// until it has to wait or loses its place in the row, by chance (`loss`); so one can
// also stand still while another does all it has to do. A write is
// two steps, and who reads in between finds half of the text; those with a condition
// wait for each other.
export function shuffled(disk: Memory, random: () => number, loss: number) {
  const waiting = new Map<string, (() => void)[]>()
  const locks = new Map<string, Promise<unknown>>()
  const ended = new Map<string, () => void>() // lets go of what one that is stopped still holds
  const row: string[] = []
  const turn = (name: string): Promise<void> => {
    const limit = limits.get(name)
    if (limit && --limit.left === 0) {
      stop(name)
      limit.told()
    }
    if (!waiting.has(name)) {
      waiting.set(name, [])
      row.splice(Math.floor(random() * (row.length + 1)), 0, name)
    }
    return new Promise(done => void (stopped.has(name) || waiting.get(name)!.push(done)))
  }
  const limits = new Map<string, { left: number; told: () => void }>()
  const stopped = new Set<string>()
  const stop = (name: string): void => {
    stopped.add(name)
    waiting.get(name)?.splice(0)
    ended.get(name)?.()
  }
  return {
    turn,
    as: (name: string): Disk => {
      const wrap = <F extends (...a: any[]) => Promise<any>>(f: F): F => (async (...a: any[]) => (await turn(name), f(...a))) as F
      const { read, bytes, list, stat, real, write, copy, clone, clear, inBulk, few, move, remove, linksIn, makeLink, modes, chmod } = disk
      const oneByOne: Disk['inBulk'] = async (how, folders) => {
        for (const f of folders) for (const file of f.names) (await turn(name), await inBulk(how, [{ ...f, names: [file] }]))
      }
      const inTwo = async (path: string, text: string, ifVersion?: number): Promise<boolean> => {
        await turn(name)
        if (!(await write(path, text.slice(0, text.length >> 1), ifVersion))) return false
        await turn(name)
        return write(path, text)
      }
      const writeInTurn = (path: string, text: string, ifVersion?: number): Promise<boolean> => {
        if (ifVersion === undefined) return inTwo(path, text)
        const mine = (locks.get(path) ?? Promise.resolve()).then(() => inTwo(path, text, ifVersion))
        const stop = new Promise<void>(done => {
          const before = ended.get(name)
          ended.set(name, () => (before?.(), done()))
        })
        locks.set(path, Promise.race([mine.catch(() => undefined), stop]))
        return mine
      }
      return { read: wrap(read), bytes: wrap(bytes), list: wrap(list), stat: wrap(stat), real: wrap(real), write: writeInTurn, copy: wrap(copy), clone: wrap(clone), clear: wrap(clear), inBulk: oneByOne, few, move: wrap(move), remove: wrap(remove), linksIn: wrap(linksIn), makeLink: wrap(makeLink), modes: wrap(modes), chmod: wrap(chmod) }
    },
    // This one does nothing any more from its n-th step on.
    stopAt: (name: string, n: number, told: () => void): void => void limits.set(name, { left: n, told }),
    // Until all these tasks have ended, or nobody is left who does something.
    during: async (tasks: Promise<unknown>[]): Promise<void> => {
      let isOver = false
      const all = Promise.all(tasks).finally(() => void (isOver = true))
      all.catch(() => undefined)
      for (let idle = 0; !isOver && idle < 50; idle++) {
        for (let i = 0; i < 40; i++) await undefined
        const name = row.find(n => waiting.get(n)!.length > 0)
        if (name === undefined) continue
        idle = 0
        const mine = waiting.get(name)!
        mine.splice(Math.floor(random() * mine.length), 1)[0]!()
        if (random() < loss) row.push(row.splice(row.indexOf(name), 1)[0]!)
      }
      if (isOver) await all
    },
  }
}
