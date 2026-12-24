// bend-guard: which version of a file stands at a place, and how many files are copied or
// moved together.

import type { Disk } from './types.ts'

// A version of a path: size and time of a file, or one of these words.
export type Stamp = string
export const FOLDER = 'folder'
export const LINK = 'link' // or something else that is no file, such as a pipe
export const CLOSED = 'closed' // a folder that cannot be read
export const isFile = (s: Stamp | undefined): s is Stamp => s !== undefined && /^\d/.test(s)
export const sizeOf = (s: Stamp): string => s.slice(0, s.indexOf('-'))
export const timeOf = (s: Stamp): number => Number(s.slice(s.indexOf('-') + 1))
export const stampOf = (e: { size: number; mtimeMs: number }): Stamp => `${e.size}-${Math.trunc(e.mtimeMs)}`
// A copy has the size of the original, and its time but for a rounding.
export const isCopy = (s: Stamp | undefined, of: Stamp | undefined): boolean => isFile(s) && isFile(of) && sizeOf(s) === sizeOf(of) && Math.abs(timeOf(s) - timeOf(of)) <= 1

const folderOf = (file: string): string => file.slice(0, file.lastIndexOf('/'))
function grouped<T>(all: readonly T[], by: (t: T) => string): T[][] {
  const groups = new Map<string, T[]>()
  for (const t of all) groups.get(by(t))?.push(t) ?? groups.set(by(t), [t])
  return [...groups.values()]
}

export type Way = readonly [from: string, to: string]

export function makeFiles(disk: Disk, fold: (path: string) => string) {
  const stampAt = async (file: string): Promise<Stamp | undefined> => {
    const s = await disk.stat(file)
    return s && (s.isLink || s.kind === 'other' ? LINK : s.kind === 'dir' ? FOLDER : stampOf(s))
  }
  // Of many files. To list a folder takes as long as to look at one or two of its files.
  async function stampsAt(files: readonly string[]): Promise<Map<string, Stamp | undefined>> {
    const found = await Promise.all(grouped(files, folderOf).map(async those => {
      const folder = folderOf(those[0]!)
      if (those.length <= disk.few) return Promise.all(those.map(async f => [f, await stampAt(f)] as const))
      const there = new Map((await disk.list(folder))?.map(e => [fold(e.name), e.kind === 'file' && !e.isLink ? stampOf(e) : LINK]))
      return those.map(f => [f, there.get(fold(f.slice(folder.length + 1)))] as const)
    }))
    return new Map(found.flat())
  }

  // Copies or moves files where many of a folder go to one other folder. The answer has the
  // new places of those that are done, with the versions there. The others are left to be
  // done one by one.
  async function inBulk(how: 'copy' | 'move' | 'take', files: readonly Way[]): Promise<Map<string, Stamp | undefined>> {
    const many = grouped(files, ([from, to]) => `${folderOf(from)}\0${folderOf(to)}`).filter(those => those.length > disk.few)
    await disk.inBulk(how, many.map(those => ({ from: folderOf(those[0]![0]), to: folderOf(those[0]![1]), names: those.map(([from]) => from.slice(from.lastIndexOf('/') + 1)) })))
    const all = many.flat()
    const is = await stampsAt(all.flat())
    return new Map(all.filter(([from, to]) => (how === 'copy' ? isCopy(is.get(to), is.get(from)) : !is.get(from))).map(([, to]) => [to, is.get(to)]))
  }

  // Copies all of them, and says what stands at the new places then.
  async function copyAll(files: readonly Way[]): Promise<Map<string, Stamp | undefined>> {
    const done = await inBulk('copy', files)
    const rest = files.filter(([, to]) => !done.has(to))
    await Promise.all(rest.map(([from, to]) => disk.copy(from, to).catch(() => undefined)))
    return new Map([...done, ...(await stampsAt(rest.map(([, to]) => to)))])
  }

  return { stampAt, stampsAt, inBulk, copyAll }
}
