// The disk of the system, as the plug-in uses it.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { type Disk, type Entry, PART } from '../../hooks/types.ts'

export const isWindows = process.platform === 'win32'
const nothing = async <T>(f: () => T): Promise<T | undefined> => {
  try {
    return f()
  } catch {
    return undefined
  }
}
const entry = (s: fs.Stats, isLink: boolean): Omit<Entry, 'name'> => ({ kind: s.isFile() ? 'file' : s.isDirectory() ? 'dir' : 'other', size: s.size, mtimeMs: s.mtimeMs, isLink })
const look = (file: string) => {
  const own = fs.lstatSync(file)
  return { ...entry(own.isSymbolicLink() ? (fs.statSync(file, { throwIfNoEntry: false }) ?? own) : own, own.isSymbolicLink()), version: own.mtimeMs + own.size / 1e6 + own.ino % 1000 }
}
const above = (file: string) => fs.mkdirSync(path.dirname(file), { recursive: true })
const copy = (from: string, to: string): void => {
  above(to)
  fs.copyFileSync(from, to)
  const s = fs.statSync(from)
  fs.utimesSync(to, s.atime, s.mtime)
}

export const real: Disk = {
  read: file => nothing(() => fs.readFileSync(file, 'utf8')),
  bytes: (file, from = 0) => nothing(() => fs.readFileSync(file).subarray(from, from + PART).toString('base64')),
  // As Claude Code lists them: a link is no folder, wherever it leads.
  list: folder => nothing(() => fs.readdirSync(folder).map(name => ({ name, ...entry(fs.lstatSync(`${folder}/${name}`), fs.lstatSync(`${folder}/${name}`).isSymbolicLink()) }))),
  stat: file => nothing(() => look(file)),
  real: file => nothing(() => fs.realpathSync.native(file).replace(/\\/g, '/')),
  write: async (file, text, ifVersion) => {
    if (ifVersion !== undefined && ifVersion !== ((await real.stat(file))?.version ?? 0)) return false
    above(file)
    fs.writeFileSync(file, text)
    return true
  },
  copy: async (from, to) => copy(from, to),
  clone: async (from, to) => fs.cpSync(from, to, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true }),
  few: 2,
  clear: async folder => fs.rmSync(folder, { recursive: true }),
  inBulk: async (how, folders) => {
    for (const { from, to, names } of folders) for (const name of names) await real[how === 'copy' ? 'copy' : 'move'](`${from}/${name}`, `${to}/${name}`).catch(() => undefined)
  },
  move: async (from, to) => (above(to), fs.renameSync(from, to)),
  remove: async file => (fs.lstatSync(file).isDirectory() ? fs.rmdirSync(file) : fs.unlinkSync(file)),
  linksIn: async files => new Map(isWindows ? [] : files.map(f => [f, fs.readlinkSync(f)])),
  makeLink: async (text, file) => {
    if (isWindows) throw new Error('it was a link, and bend-guard cannot make one here')
    fs.symlinkSync(text, file)
  },
  modes: async files => new Map(isWindows ? [] : files.map(f => [f, (fs.statSync(f).mode & 0o777).toString(8)])),
  chmod: async modes => modes.forEach((mode, file) => fs.chmodSync(file, parseInt(mode, 8))),
}

// git with a home folder of its own.
export function gitIn(home: string) {
  // What was committed before a call was not written in the same second.
  const own = { isInCall: false }
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: home, GIT_CONFIG_NOSYSTEM: '1' }
  fs.writeFileSync(`${home}/.gitconfig`, '[user]\n\tname = Ann\n\temail = ann@example.com\n[init]\n\tdefaultBranch = main\n[pull]\n\trebase = false\n[core]\n\tautocrlf = false\n[protocol "file"]\n\tallow = always\n[advice]\n\tdetachedHead = false\n[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n')
  return {
    own,
    // Its output. `isAny`: it can stop at a conflict.
    run: (folder: string, args: readonly string[], isAny = false): string => {
      const r = spawnSync('git', ['-C', folder, ...args], { env: own.isInCall ? env : { ...env, GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' }, encoding: 'utf8' })
      if (r.status !== 0 && !isAny) throw new Error(`git ${args.join(' ')}: ${r.stderr}${r.stdout}`)
      return r.stdout
    },
    // As the plug-in runs it.
    plugin: async (folder: string, args: readonly string[], more: { stdin?: string; env?: Record<string, string> } = {}): Promise<string | undefined> => {
      const r = spawnSync('git', ['-C', folder, ...args], { env: { ...env, ...more.env }, encoding: 'utf8', input: more.stdin })
      return r.status === 0 || (r.status === 1 && args.includes('merge-tree')) ? r.stdout : undefined
    },
    version: execFileSync('git', ['--version'], { encoding: 'utf8' }).match(/(\d+)\.(\d+)/)!.slice(1).map(Number),
  }
}
