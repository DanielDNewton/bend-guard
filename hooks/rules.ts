// The rules of a project as data: read BEND_RULES.md, check what Claude sorted
// its lines into, say it in plain words, store what the user approved.

import type { BendRule, Disk, Line, Project, Rule } from './types.ts'

export const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

// Tells whether a text has changed (FNV-1a).
export function fingerprint(text: string): string {
  const t = text.replace(/\r\n/g, '\n')
  let hash = 0x811c9dc5
  for (let i = 0; i < t.length; i++) hash = Math.imul(hash ^ t.charCodeAt(i), 0x01000193)
  return `${t.length}-${(hash >>> 0).toString(16)}`
}
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

// ------------------------------------------------------------ BEND_RULES.md

// The numbered lines, as Markdown reads them: a number that is indented under
// another belongs to its text, and one in a code block or a comment is no rule.
export function numbered(markdown: string): { line: number; text: string }[] {
  const found: { line: number; rows: string[]; column: number }[] = []
  let item: (typeof found)[number] | undefined
  let fence: string | undefined
  let afterBlank = false
  const rows = markdown.replace(/^\uFEFF/, '').replace(/^[ \t]*<!--[\s\S]*?-->/gm, '').split(/\r\n|\r|\n/)
  for (const raw of rows) {
    const row = raw.replace(/\t/g, '    ')
    const text = row.trim()
    const indent = row.length - row.trimStart().length
    if (fence !== undefined) {
      if (text.startsWith(fence) && text === fence[0]!.repeat(text.length)) fence = undefined
      else item?.rows.push(text)
      continue
    }
    if (text === '') {
      afterBlank = true
      continue
    }
    const isInside = item !== undefined && indent >= item.column
    const goesOn = item !== undefined && (indent > 0 || !afterBlank)
    afterBlank = false
    fence = /^(`{3,})[^`]*$|^(~{3,})/.exec(text)?.slice(1).find(Boolean)
    if (fence !== undefined) {
      if (!goesOn) item = undefined
      continue
    }
    const start = /^(\d{1,9})[.)](?:\s+(.*))?$/.exec(text)
    if (start && !isInside && (item || indent < 4)) {
      item = { line: Number(start[1]), rows: [start[2] ?? ''], column: indent + start[1]!.length + 2 }
      found.push(item)
    } else if (!isInside && /^(#{1,6}(\s|$)|([-*_])(\s*\3){2,}$)/.test(text)) item = undefined
    else if (goesOn) item!.rows.push(text)
    else item = undefined
  }
  return found.map(f => ({ line: f.line, text: squash(f.rows.join(' ')) })).filter(f => f.text !== '')
}

// ---------------------------------------------------------------- one rule

// A path of a rule without its trailing slash, or what is wrong with it.
function pathOf(path: unknown): { path: string } | { fault: string } {
  if (typeof path !== 'string' || path.trim() === '') return { fault: 'a path is missing.' }
  const wrong = (what: string) => ({ fault: `the path ${JSON.stringify(path)} ${what}` })
  if (/\p{Cc}/u.test(path)) return wrong('holds a line break or another control character.')
  if (path.includes('\\')) return wrong('has a backslash. Write it with forward slashes.')
  if (/^(\/|~|[a-z]:)/i.test(path)) return wrong('does not start in the project folder. Write it from there, like "docs/api".')
  if (/[*?]/.test(path)) return wrong('has a wildcard. A rule holds for one file or one folder; name it.')
  const parts = path.split('/').filter(part => part !== '' && part !== '.')
  if (parts.includes('..')) return wrong('has ".." in it. Write the path without it.')
  if (parts.length === 0) return wrong('is the whole project. Name a file or a folder in it.')
  return { path: parts.join('/') }
}

function ruleOf(raw: unknown): { rule: Rule } | { fault: string } {
  const r = isObject(raw) ? raw : {}
  switch (r.kind) {
    case 'NoChange':
    case 'NoEdit':
    case 'NoReadOrChange':
    case 'TreeDeleteOnlyUnder': {
      const p = pathOf(r.path)
      return 'fault' in p ? p : { rule: { kind: r.kind, path: p.path } }
    }
    case 'NoPushTo':
      if (typeof r.branch !== 'string' || !/^(?!-|refs\/)[^\s\p{Cc}*?[\\~^:]+$/u.test(r.branch)) return { fault: `NoPushTo has the name of one branch, like "main", not ${JSON.stringify(r.branch)}.` }
      return { rule: { kind: r.kind, branch: r.branch } }
    case 'Remind':
      if (typeof r.command !== 'string' || r.command.trim() === '' || /\p{Cc}/u.test(r.command)) return { fault: `Remind has one command on one row, like "npm test", not ${JSON.stringify(r.command)}.` }
      return { rule: { kind: r.kind, command: r.command.trim() } }
    case 'NoForcePush':
    case 'AskInstall':
    case 'AskNewFolder':
      return { rule: { kind: r.kind } }
    default:
      return { fault: `there is no kind of rule ${JSON.stringify(r.kind)}.` }
  }
}

// Lines from a draft or from approved.json; only what has no fault comes back.
function linesOf(raw: unknown): { lines: Line[]; faults: string[] } {
  if (!Array.isArray(raw)) return { lines: [], faults: ['It has no list of lines.'] }
  const lines: Line[] = []
  const faults: string[] = []
  for (const entry of raw) {
    if (!isObject(entry) || !Number.isInteger(entry.line) || typeof entry.text !== 'string') {
      faults.push(`An entry has no line number or no text: ${JSON.stringify(entry)}`)
      continue
    }
    const line: Line = { line: entry.line as number, text: squash(entry.text), rules: [] }
    const rules = entry.rules ?? []
    if (!Array.isArray(rules)) {
      faults.push(`Line ${line.line}: "rules" is not a list.`)
      continue
    }
    for (const rule of rules) {
      const r = ruleOf(rule)
      if ('rule' in r) line.rules.push(r.rule)
      else faults.push(`Line ${line.line}: ${r.fault}`)
    }
    if (typeof entry.note === 'string' && entry.note.trim() !== '') line.note = squash(entry.note)
    else if (rules.length === 0) faults.push(`Line ${line.line} has no rule and no note. Say in the note why.`)
    lines.push(line)
  }
  const trees = lines.flatMap(l => l.rules.filter(r => r.kind === 'TreeDeleteOnlyUnder').map(() => l.line))
  if (trees.length > 1) faults.push(`TreeDeleteOnlyUnder stands more than once (line ${trees.join(', line ')}). A project can name one folder for it.`)
  return { lines, faults }
}

// --------------------------------------------------------------- the draft

const twice = (numbers: number[]) => [...new Set(numbers.filter((n, i) => numbers.indexOf(n) !== i))]

// What Claude wrote for a project, checked against BEND_RULES.md.
export function checkDraft(draftText: string, rulesText: string): { ok: true; lines: Line[] } | { ok: false; faults: string[] } {
  const wanted = numbered(rulesText)
  if (wanted.length === 0) return { ok: false, faults: ['BEND_RULES.md has no numbered line. A rule starts with its number, like "1. Never edit files in specs/."'] }
  const same = twice(wanted.map(w => w.line))
  if (same.length > 0) return { ok: false, faults: same.map(n => `BEND_RULES.md has more than one rule with the number ${n}. Give each rule its own number.`) }
  let draft: unknown
  try {
    draft = JSON.parse(draftText.replace(/^\uFEFF/, ''))
  } catch (e) {
    return { ok: false, faults: [`The draft is not valid JSON: ${(e as Error).message}`] }
  }
  const { lines, faults } = linesOf(isObject(draft) ? draft.lines : undefined)
  for (const n of twice(lines.map(l => l.line))) faults.push(`Line ${n} is in the draft more than once.`)
  for (const w of wanted) {
    const l = lines.find(x => x.line === w.line)
    if (!l) faults.push(`Line ${w.line} is not in the draft: ${w.text}`)
    else if (l.text !== w.text) faults.push(`Line ${w.line} has another text in the draft. BEND_RULES.md says: ${w.text}`)
  }
  for (const l of lines) if (!wanted.some(w => w.line === l.line)) faults.push(`The draft has a line ${l.line}, but BEND_RULES.md has none with that number.`)
  if (faults.length > 0) return { ok: false, faults }
  return { ok: true, lines: wanted.map(w => lines.find(l => l.line === w.line)!) }
}

// ----------------------------------------------------------- in plain words

// `kindOf`: what stands at the path of the rule now. A folder is written with a slash.
export type KindOf = (path: string) => 'dir' | 'file' | 'other' | undefined
export function say(rule: Rule, kindOf: KindOf): string {
  const named = (path: string) => (kindOf(path) === 'dir' ? `${path}/` : path)
  switch (rule.kind) {
    case 'NoChange':
      return `${named(rule.path)} stays as it is. An edit is refused, and what a program changes there is put back.`
    case 'NoEdit':
      return `${named(rule.path)} is not edited by hand. An edit is refused; a program, such as a build, may write there, and it may be deleted.`
    case 'NoReadOrChange':
      return `${named(rule.path)} is not read and stays as it is. Reading and editing it are refused, what a program changes there is put back, and its content is blanked in what Claude sees.`
    case 'TreeDeleteOnlyUnder':
      return `A command in the project that deletes a folder with everything in it is refused, unless the folder is under ${rule.path}/.`
    case 'NoForcePush':
      return 'A git push that replaces what is on the server is refused: a forced push, a moved tag.'
    case 'NoPushTo':
      return `A git push to the branch ${rule.branch} is refused.`
    case 'AskInstall':
      return 'You are asked before a package is installed.'
    case 'AskNewFolder':
      return 'You are asked before a new folder is made at the top of the project.'
    case 'Remind':
      return `When files changed and "${rule.command}" did not run after that, Claude is reminded before it ends its turn.`
  }
}

const SAYS_NEVER = /\b(never|nobody|no one|do not|don['\u2019]t|must not|may not|cannot|not allowed|forbidden)\b/i
// something in backticks, a path with a slash, a file name, or a well-known command
const NAMES_SOMETHING = /`[^`]+`|[\w.-]\/|(^|\s)\.\w|\b[\w-]{2,}\.[a-z]\w{0,4}\b|\b(git|push|npm|rm)\b/i

// All lines for the user to approve.
export function show(project: string, lines: readonly Line[], kindOf: KindOf): string {
  const out = [`Rules for ${project}`]
  for (const l of lines) {
    out.push('', `${l.line}. ${l.text}`)
    for (const rule of l.rules) {
      out.push(`   ${say(rule, kindOf)}`)
      if ((rule.kind === 'NoChange' || rule.kind === 'NoReadOrChange') && !kindOf(rule.path)) out.push(`   LOOK: there is no ${rule.path} in the project now.`)
    }
    if (l.rules.length > 0) {
      if (l.note) out.push(`   Note: ${l.note}`)
    } else if (SAYS_NEVER.test(l.text) && NAMES_SOMETHING.test(l.text)) out.push(`   CHECK THIS: the line forbids something, but bend-guard does not enforce it. ${l.note ?? ''}`.trimEnd())
    else out.push(`   Not enforced, left to Claude. ${l.note ?? ''}`.trimEnd())
  }
  return out.join('\n')
}

// ---------------------------------------------------------- for other parts

export const bendRules = (lines: readonly Line[]): BendRule[] =>
  lines.flatMap(l => l.rules).flatMap((r): BendRule[] => ('path' in r ? [{ $: r.kind, rel: r.path }] : r.kind === 'NoPushTo' ? [{ $: r.kind, branch: r.branch }] : r.kind === 'NoForcePush' ? [{ $: r.kind }] : []))

export const zones = (lines: readonly Line[]): { path: string; line: number; isSecret: boolean }[] =>
  lines.flatMap(l => l.rules.flatMap(r => (r.kind === 'NoChange' || r.kind === 'NoReadOrChange' ? [{ path: r.path, line: l.line, isSecret: r.kind === 'NoReadOrChange' }] : [])))

// ------------------------------------------------------------ the approvals

// `C:/...` and `//server/...`: there a backslash is a slash, and capitals count
// for nothing.
const isWindows = (root: string) => /^([a-z]:|[\\/]{2})/i.test(root)
const keyOf = (path: string, windows: boolean) => (windows ? path.replace(/\\/g, '/').toLowerCase() : path).replace(/\/+$/, '')

// The text of approved.json. The seal says that bend-guard wrote it.
export function approvedText(approved: readonly Project[]): string {
  const projects = Object.fromEntries(approved.map(({ root, ...rest }) => [root, rest]))
  return `${JSON.stringify({ version: 3, seal: fingerprint(JSON.stringify(projects)), projects }, null, 2)}\n`
}

export function readApproved(text: string | undefined): { projects: Project[]; fault?: string } {
  if (text === undefined) return { projects: [] }
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    return { projects: [], fault: 'approved.json cannot be read, so no rules are in force. Approve them again with /bend-guard:rules.' }
  }
  if (!isObject(file) || file.version !== 3 || !isObject(file.projects)) return { projects: [], fault: 'approved.json is from another version of bend-guard, so no rules are in force. Approve them again with /bend-guard:rules.' }
  if (file.seal !== fingerprint(JSON.stringify(file.projects))) return { projects: [], fault: 'approved.json was changed by something else than bend-guard, so no rules are in force. Approve them again with /bend-guard:rules.' }
  const projects: Project[] = []
  const damaged: string[] = []
  for (const [root, p] of Object.entries(file.projects)) {
    const { lines, faults } = linesOf(isObject(p) ? p.lines : undefined)
    if (!isObject(p) || faults.length > 0 || typeof p.rulesHash !== 'string' || (p.mode !== 'on' && p.mode !== 'off') || typeof p.approvedAt !== 'string') damaged.push(root)
    else projects.push({ root, lines, rulesHash: p.rulesHash, mode: p.mode, approvedAt: p.approvedAt })
  }
  if (damaged.length === 0) return { projects }
  return { projects, fault: `approved.json is damaged for ${damaged.join(' and ')}, so no rules are in force there. Approve them again with /bend-guard:rules.` }
}

// Whether a folder is this one or lies in it.
export const holds = (root: string, folder: string): boolean => `${keyOf(folder, isWindows(root))}/`.startsWith(`${keyOf(root, isWindows(root))}/`)

// Changes approved.json as it stands on the disk. A session that wrote between
// the look and the write makes the write fail, and it starts again from there.
async function update(disk: Disk, folder: string, change: (projects: Project[]) => Project[]): Promise<void> {
  const file = `${folder}/approved.json`
  for (let tries = 0; tries < 20; tries++) {
    const stat = await disk.stat(file) // before the read, so that the version is never newer than the text
    const text = stat && (await disk.read(file))
    if (stat && text === undefined) throw new Error(`${file} cannot be read. Nothing was changed.`)
    const { projects, fault } = readApproved(text)
    if (fault) await disk.copy(file, `${folder}/approved.before.json`)
    if (await disk.write(file, approvedText(change(projects)), stat ? stat.version : 0)) return
  }
  throw new Error(`${file} was changed by another session each time. Nothing was changed; try again.`)
}

export async function approve(disk: Disk, folder: string, project: Project): Promise<void> {
  await update(disk, folder, projects => [...projects.filter(p => slugOf(p.root) !== slugOf(project.root)), project])
}

export async function forget(disk: Disk, folder: string, root: string): Promise<void> {
  await update(disk, folder, projects => projects.filter(p => slugOf(p.root) !== slugOf(root)))
}

// The name of a project's folder in bend-guard's own. No two roots share one:
// "/" is "+", and a "+" or "%" in a name is written as its code.
export function slugOf(root: string): string {
  const windows = isWindows(root)
  const key = keyOf(root, windows).replace(/[%+]/g, c => (c === '+' ? '%2b' : '%25'))
  return (windows ? key.replace(/^([a-z]):/, '$1') : key).replace(/\//g, '+') || '+'
}
export const rootOf = (slug: string): string => slug.replace(/^[a-z](?=\+|$)/, '$&:').replace(/\+/g, '/').replace(/%2b/g, '+').replace(/%25/g, '%')
