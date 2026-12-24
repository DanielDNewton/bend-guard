// bend-guard: what the user decides. The rules that Claude has sorted come into
// force with a yes; /bend-guard shows them and switches them on and off.

import type { Guard, Guards } from './guards.ts'
import { approve, checkDraft, fingerprint, forget, holds, show, slugOf } from './rules.ts'
import { names, reason } from './tell.ts'
import type { Disk, Line } from './types.ts'
import { type Change, worthy } from './watch.ts'

export type Desk = {
  guards: Guards
  here: () => Promise<Guard[]> // of the session as it is now, its project first
  own: string // bend-guard's folder
  root: string // where the session works
  disk: Disk
}

export const RULES = 'BEND_RULES.md'
const YES = 'Yes, switch them on'

type Pending = { root: string; lines: Line[]; rulesHash: string; draft: string }
let pending: Pending | undefined

const hashOf = async (disk: Disk, root: string): Promise<string> => fingerprint((await disk.read(`${root}/${RULES}`)) ?? '')
export const OUTDATED = `${RULES} has changed since you approved it. The approved rules stay in force. To sort the new ones, type /bend-guard:rules`

// What the user has to know when a session starts.
export async function greeting(disk: Disk, root: string, g: Guard | undefined): Promise<string | undefined> {
  if (!g) return (await disk.stat(`${root}/${RULES}`)) ? `The rules in ${RULES} are not in force yet. To sort and approve them, type /bend-guard:rules` : undefined
  if (!g.isOn) return 'The rules of this project are OFF. To switch them on: /bend-guard on'
  return (await hashOf(disk, g.project.root)) === g.project.rulesHash ? undefined : OUTDATED
}

// ---------------------------------------------------------------- approving

// Claude has written what the lines of BEND_RULES.md mean. The user sees it and says
// yes or no; only that puts rules in force. `r`: the result of Claude's Write.
export async function offer($: any, desk: Desk, draft: string, r: any): Promise<any> {
  if (!r || 'deny' in r || r.isError) return r
  const tell = (text: string) => ({ ...r, context: [...(r.context ?? []), `bend-guard: ${text}`] })
  const { disk } = desk
  // The project as the session spells it: Claude can write its path in another way.
  const folder = draft.slice(0, draft.lastIndexOf('/')) || '/'
  const real = await disk.real(folder)
  const root = holds(folder, desk.root) ? folder : real !== undefined && real === (await disk.real(desk.root)) ? desk.root : undefined
  if (root === undefined) return tell(`this session does not work in ${folder}, so its rules cannot be approved here. Tell the user to start Claude Code in that folder and to type /bend-guard:rules there.`)
  const checked = checkDraft((await disk.read(draft)) ?? '', (await disk.read(`${root}/${RULES}`)) ?? '')
  if (!checked.ok) return tell(`the draft has faults. Correct them:\n${checked.faults.map(f => `- ${f}`).join('\n')}`)
  pending = { root, lines: checked.lines, rulesHash: await hashOf(disk, root), draft }
  // The rules stand in the question itself: a line in the transcript has no line breaks.
  const rules = await shown(disk, root, checked.lines)
  const said = await $.ui.ask(`${rules}\n\nAre these the right rules?`, { options: [YES, 'No'], header: 'bend-guard' }).catch(() => undefined)
  if (said === undefined) return tell('the user has not answered. They see the rules with /bend-guard, and put them in force with /bend-guard yes. Stop here.')
  if (said === YES) return tell(`the user said yes. ${await activate($, desk)}`)
  pending = undefined
  if (said === 'No') return tell('the user did not approve the rules. Ask what should be different.')
  return tell(`the user did not approve the rules and said: ${said}\nChange the draft and write it once more, or say which line of ${RULES} the user has to change.`)
}

async function shown(disk: Disk, root: string, lines: readonly Line[]): Promise<string> {
  const kinds = new Map<string, any>()
  for (const r of lines.flatMap(l => l.rules)) if ('path' in r) kinds.set(r.path, (await disk.stat(`${root}/${r.path}`))?.kind)
  return show(root, lines, path => kinds.get(path))
}

async function activate($: any, desk: Desk): Promise<string> {
  const { root, lines, rulesHash, draft } = pending!
  const { disk } = desk
  await approve(disk, desk.own, { root, lines, rulesHash, mode: 'on', approvedAt: new Date(await $.clock.now()).toISOString() })
  await disk.remove(draft).catch(() => undefined)
  pending = undefined
  const g = (await desk.here()).find(x => slugOf(x.root) === slugOf(root))
  if (!g) return `The rules for ${root} are stored.`
  try {
    const { files, uncovered } = await g.watch.adopt()
    const start = await $.clock.now()
    await g.watch.look()
    const ms = (await $.clock.now()) - start
    const size = files.reduce((n, stamp) => n + Number(stamp.split('-')[0]), 0)
    return [
      `The rules are in force. bend-guard has copied the ${files.length} files that it puts back (${(size / 1e6).toFixed(1)} MB).`,
      ...(uncovered.length > 0 ? [`It could not copy ${names(uncovered)}.`] : []),
      ...(ms > 100 ? [`Each command waits ${((2 * ms) / 1000).toFixed(1)} seconds for the look at them.`] : []),
    ].join(' ')
  } catch (e) {
    return `The rules are in force, but what a program changes cannot be put back: ${reason(e)}`
  }
}

// ------------------------------------------------------------- /bend-guard

// Only the user changes something with the command. Where Claude Code cannot tell who
// typed it, the user is asked.
async function isPerson($: any, origin: any, question: string): Promise<boolean> {
  if (/^(composer|bridge|slack-ping)$/.test(origin?.kind)) return true
  if (!/^(sdk|unclassified)$/.test(origin?.kind)) return false
  return $.ui.ask(question, { options: ['No', 'Yes'], header: 'bend-guard' }).then((a: string) => a === 'Yes', () => false)
}

const REFUSED = 'Only the user can do that, in a session where Claude Code can ask.'

export async function answer($: any, desk: Desk, word: string, origin: any): Promise<string> {
  const all = await desk.here()
  const g = all[0]
  const { disk, own } = desk
  if (word === 'yes') {
    if (!pending) return `There are no rules waiting for a yes. To sort the lines of ${RULES}, type /bend-guard:rules`
    if (!(await isPerson($, origin, `Switch the rules for ${pending.root} on?`))) return REFUSED
    const rules = await shown(disk, pending.root, pending.lines)
    return `${rules}\n\n${await activate($, desk)}`
  }
  // The last line is the one that a small window shows.
  const waiting = word === '' && pending ? [await shown(disk, pending.root, pending.lines), 'These rules wait for your yes: /bend-guard yes'] : []
  if (!g && waiting.length > 0) return waiting.join('\n\n')
  if (!g) return `${desk.guards.fault() || `No rules are in force here (${desk.root}).`} To write or approve some, type /bend-guard:rules`
  const { project } = g
  // One that is approved in a folder of another one holds together with it.
  const projects = [...new Map(all.map(x => [x.project.root, x.project])).values()]
  const roots = projects.map(p => p.root).join(' and ')
  if (word === 'on' || word === 'off') {
    if (!(await isPerson($, origin, `Switch the rules for ${roots} ${word}?`))) return REFUSED
    for (const p of projects) await approve(disk, own, { ...p, mode: word })
    // What was done while they were off was meant.
    if (word === 'on') for (const x of await desk.here()) await x.watch.adopt()
    return word === 'on' ? 'The rules are in force again.' : `The rules for ${roots} are off, in every session, until you type /bend-guard on. What they would have refused is written to ${own}/log.tsv`
  }
  if (word === 'forget') {
    if (!(await isPerson($, origin, `Forget the rules for ${project.root}?`))) return REFUSED
    await forget(disk, own, project.root)
    return `The rules of this project are no longer in force. The copies are still in ${own}/kept/${slugOf(project.root)}`
  }
  if (word === 'keep') {
    if (!(await isPerson($, origin, 'Take the last change of a protected file as your own?'))) return REFUSED
    return keep(all)
  }
  if (word !== '') return `There is no "/bend-guard ${word}". There are: on, off, keep, yes, forget.`
  const lately = (await history(all)).slice(0, 5)
  const now = await $.clock.now()
  const outdated = await Promise.all(projects.map(async p => ((await hashOf(disk, p.root)) === p.rulesHash ? [] : [OUTDATED])))
  return [
    ...(await Promise.all(projects.map(p => shown(disk, p.root, p.lines)))),
    lately.length > 0 ? `Lately:\n${lately.map(h => `- ${ago(now - timeOf(h.time))}: ${told(h)}`).join('\n')}\n\nTo take the last change that was put back after all: /bend-guard keep` : 'Nothing had to be put back lately.',
    ...new Set(outdated.flat()),
    `${projects.every(p => p.mode === 'on') ? 'The rules are in force. To switch them off: /bend-guard off' : 'The rules are OFF. To switch them on: /bend-guard on'}`,
    ...waiting,
  ].join('\n\n')
}

// One entry of what happened lately.
function told({ how, changes }: { how: string; changes: readonly Change[] }): string {
  const [failed, others] = [true, false].map(is => names(worthy(changes.filter(c => (c.failed !== undefined) === is)).map(c => c.path)))
  const what: Record<string, string> = { 'put back': 'put back', brought: 'git brought another version of', kept: 'you took the change of' }
  return [others && `${what[how] ?? 'your edit of'} ${others}`, failed && `could not put back ${failed}`].filter(Boolean).join('; ')
}

// The name of a folder in changed/ begins with its time: 2030-01-01T10-00-00-000Z
const timeOf = (name: string): number => Date.parse(name.slice(0, 24).replace(/T(\d\d)-(\d\d)-(\d\d)-(\d+)Z$/, 'T$1:$2:$3.$4Z'))
function ago(ms: number): string {
  for (const [name, size] of [['day', 86_400_000], ['hour', 3_600_000], ['minute', 60_000]] as const) {
    const n = Math.floor(ms / size)
    if (n > 0) return `${n} ${name}${n > 1 ? 's' : ''} ago`
  }
  return 'just now'
}

const history = async (all: readonly Guard[]) => (await Promise.all(all.map(async g => (await g.watch.history()).map(h => ({ ...h, guard: g }))))).flat().sort((a, b) => (a.time < b.time ? 1 : -1))

async function keep(all: readonly Guard[]): Promise<string> {
  const TAKEN = 'Taken as your own, and protected like this from now on'
  const own = (await Promise.all(all.map(g => g.watch.take()))).flat()
  if (own.length > 0) return `${TAKEN}: ${names(own)}`
  const last = (await history(all)).find(h => h.how === 'put back')
  if (!last) return 'Nothing was put back lately.'
  const done = await last.guard.watch.keep()
  const [failed, taken] = [done.filter(c => c.failed), done.filter(c => !c.failed)]
  return [taken.length > 0 && `${TAKEN}: ${names(taken.map(c => c.path))}`, failed.length > 0 && `Not taken: ${failed.map(c => `${c.path}: ${c.failed}`).join('; ')}`].filter(Boolean).join('. ')
}
