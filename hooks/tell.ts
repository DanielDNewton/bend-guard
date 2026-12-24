// bend-guard: what the user and Claude are told, and the log.

import type { Commit } from './git.ts'
import type { Guard } from './guards.ts'
import type { Disk, Project } from './types.ts'
import { blank } from './wall.ts'
import type { Change } from './watch.ts'

export const short = (text: string, n = 60): string => {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n)}...` : t
}
export const reason = (e: unknown): string => short(String((e as Error)?.message ?? e), 300)

// Three names, and how many more there are.
export const names = (all: readonly string[]): string => all.slice(0, 3).join(', ') + (all.length > 3 ? ` and ${all.length - 3} more` : '')

export const lineOf = (project: Project, line: number): string => {
  const l = project.lines.find(x => x.line === line)
  return l ? `BEND_RULES.md line ${l.line}: "${l.text}"` : "only the user changes bend-guard's rules"
}

// The line that a refusal is about, found by the path or the branch in its reason.
export function cited(project: Project, why: string): string {
  const text = why.toLowerCase()
  const line = project.lines.find(l => l.rules.some(r => ('path' in r && text.includes(r.path.toLowerCase())) || ('branch' in r && why.includes(r.branch)) || (r.kind === 'NoForcePush' && /\bforce/.test(text))))
  return line ? ` (${lineOf(project, line.line)})` : ''
}

const LISTED = 12
// For Claude. `how`: when protected files were changed.
export function report(g: Guard, changes: readonly Change[], how: string): string {
  const rows = changes.slice(0, LISTED).map(c => `- ${c.path} was ${c.what}${c.isOlder ? ' before that' : ''}${c.failed ? `. IT COULD NOT BE PUT BACK: ${c.failed}${c.isOver ? '' : '. It is tried again at the next call'}` : c.note ? `. ${c.note}` : ''} (${lineOf(g.project, c.line)})`)
  if (changes.length > LISTED) rows.push(`- and ${changes.length - LISTED} more`)
  return `bend-guard: ${how} ${changes.some(c => c.failed) ? 'Not all of that could be undone' : 'The changes are undone, so do not count on them'}:\n${rows.join('\n')}`
}

const named = (commits: readonly Commit[]): string => `the commit${commits.length > 1 ? 's' : ''} ${names(commits.map(c => `${c.id} "${short(c.what)}"`))}`

// For Claude. A commit that was made holds versions of protected files that nobody may
// write. Whose it is cannot be seen, and a wrong guess would take a change of the user or
// of somebody else out again.
export function inCommits(g: Guard, commits: readonly Commit[], isPutBack: boolean): string {
  const files = [...new Set(commits.flatMap(c => c.files))]
  const lines = [...new Set(files.map(f => lineOf(g.project, g.watch.lineOf(f))))]
  return `bend-guard: ${named(commits)} changed ${names(files)} (${names(lines)}). If your command has made this change, take it out of the commit again${isPutBack ? ': the files stand here as they have to be' : ''}. If the user or somebody else has made it, leave the commit as it is and tell the user${isPutBack ? '; they can take its version with /bend-guard keep' : ''}.${commits.some(c => c.isAgain) ? ' The same change was refused before. When a hook of git makes it in each commit, the user has to decide.' : ''}`
}

// For Claude. Git's index had other versions of these files, and the folder did not.
export function inIndex(g: Guard, files: readonly string[]): string {
  const lines = [...new Set(files.map(f => lineOf(g.project, g.watch.lineOf(f))))]
  return `bend-guard: a change of ${names(files)} was staged for the next commit (${names(lines)}). It is not staged any more, and git's index is as before.`
}

// For the user. Claude Code puts the name of the plugin before each line.
export function putBack(changes: readonly Change[], what: string, { commits = [] as readonly Commit[], conflicts = [] as readonly string[] } = {}): string {
  const failed = changes.find(c => c.failed)
  if (failed) return `${failed.path} was ${failed.what} by ${what} and could not be put back: ${failed.failed}.${failed.isOver ? '' : ' It is tried again at the next command.'}`
  const pick = (is: (c: Change) => boolean): string => names(changes.filter(is).map(c => c.path))
  const [added, others, older] = [pick(c => c.what === 'added' && !c.isOlder), pick(c => c.what !== 'added' && !c.isOlder), pick(c => c.isOlder === true)]
  return [others && `Put back ${others}, changed while ${what} ran.`, added && `Removed ${added}, added while ${what} ran.`, older && `Put right ${older}, which another command had changed before ${what}.`, ...new Set(changes.map(c => c.note && `${c.note}.`)), commits.length > 0 && `The change is in ${named(commits)} too.`, conflicts.length > 0 && `git has left a conflict in ${names(conflicts)}: only you can put the two versions together.`, 'If it was meant: /bend-guard keep'].filter(Boolean).join(' ')
}

const told = new Set<string>()
// A line for the user, once in a session.
export function once($: any, text: string): void {
  if (told.has(text)) return
  told.add(text)
  $.ui.log(text)
}

// One line for each refusal, each repair and, while the rules are off, for each call
// that they would have refused.
export async function writeLog(disk: Disk, own: string, session: string, at: number, g: Guard, what: string, text: string): Promise<void> {
  const file = `${own}/log.tsv`
  const line = [new Date(at).toISOString(), session, g.root, what, short(blank(text, g.known), 400)].join('\t')
  for (let tries = 0; tries < 20; tries++) {
    const s = await disk.stat(file)
    const old = s ? await disk.read(file) : ''
    if (old === undefined || (await disk.write(file, `${old}${line}\n`, s?.version ?? 0).catch(() => true))) return
  }
}
