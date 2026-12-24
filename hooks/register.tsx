// bend-guard: the wiring. It hands each call to the checker, watches what the call
// does to the protected files, and blanks what Claude may not read.

import type { Register } from 'claude-code'

import { type Turn, askFirst, newTurn, record, reminder } from './asks.ts'
import { actionsOf, bendCall } from './call.ts'
import { type Desk, OUTDATED, RULES, answer, greeting, offer } from './command.ts'
import { gitEnv, keepHooks } from './git-env.ts'
import { type Guard, type Guards, makeGuards, slashes } from './guards.ts'
import checker from './policy.mjs'
import { slugOf } from './rules.ts'
import { cited, inCommits, inIndex, names, once, putBack, reason, report, short, writeLog } from './tell.ts'
import { type BendMeaning, type Disk, PART, type Rule } from './types.ts'
import { blank } from './wall.ts'
import { BEAT, type Change, type Open } from './watch.ts'

const DRAFT = 'BEND_RULES.draft.json'

// These change no file by themselves; the calls of an agent come one by one.
const QUIET = /^(Read|Grep|Glob|LS|WebFetch|WebSearch|ToolSearch|TodoWrite|Task\w*|Agent|Workflow|Skill|AskUserQuestion|SendMessage|ListAgents|StructuredOutput|EnterPlanMode|ExitPlanMode|BashOutput|KillShell|Cron\w*|PushNotification)$/

// Longer than this, a command is not read before it runs. It is watched like any other.
const READABLE = 100_000

// ---------------------------------------------------------------- the session

type Watched = { guard: Guard; open: Open }[]

let guards: Guards | undefined
let own = '' // bend-guard's folder
let id = ''
let isWindows = false
let root = '' // where the session works
let turn: Turn = newTurn()
let isBeating = false
// Calls that go on in the background, by the id of the call.
const running = new Map<string, { task: string; what: string; watched: Watched }>()
// Calls that the user has stopped. Within such a call nothing can be read any more, so
// what it has done is looked at as soon as it has ended.
const stopped: { what: string; watched: Watched }[] = []
const late: string[] = [] // what Claude hears at the next prompt

// Of a file it copies the content and the times, not the rights.
const ROBOCOPY = '/COPY:DT /XJ /R:0 /W:0 /MT /NFL /NDL /NJH /NJS /NP'.split(' ')

const diskOf = ($: any): Disk => ({
  read: path => $.fs.read(path).then((t: unknown) => (typeof t === 'string' ? t : undefined), () => undefined),
  bytes: (path, from = 0) => $.fs.read(path, { as: 'bytes', offset: from, length: PART }).then((b: any) => b?.base64, () => undefined),
  list: folder => $.fs.list(folder).catch(() => undefined),
  stat: path => $.fs.stat(path).catch(() => undefined),
  real: path => $.fs.stat(path, { resolve: true }).then((s: any) => s.realPath && slashes(s.realPath), () => undefined),
  write: async (path, text, ifVersion) => (await $.fs.write(path, text, ...(ifVersion === undefined ? [] : [{ ifVersion }])))?.isSet !== false,
  copy: (from, to) => $.fs.copy(from, to),
  clone: async (from, to) => {
    // Without the rights of the originals, in which some could not be removed again.
    const how = isWindows ? ['robocopy', ...[from, to].map(p => p.replace(/\//g, '\\')), '/E', ...ROBOCOPY] : ['sh', '-c', 'mkdir -p "$3" && cp -RHp "$1" "$2"; chmod -R u+rwX,go= "$2"', 'sh', from, to, to.slice(0, to.lastIndexOf('/'))]
    await $.process.run(how, { timeoutMs: 120_000 })
  },
  clear: async folder => {
    // In a variable, because a % or & in it would mean something on the command line.
    const how = isWindows ? ['cmd', '/d', '/v:on', '/c', 'rd /s /q !FOLDER!'] : ['rm', '-rf', '--', folder]
    await $.process.run(how, { timeoutMs: 120_000, ...(isWindows ? { env: { FOLDER: `"${folder.replace(/\//g, '\\')}"` } } : {}) })
  },
  // To start a program takes about 70 ms on Windows, and 3 elsewhere.
  few: isWindows ? 15 : 2,
  inBulk: async (how, folders) => {
    const runs = folders.flatMap(({ from, to, names }) => (isWindows ? inBulkOnWindows($, how, from, to, names) : inParts(names).map(some => () => $.process.run(['sh', '-c', IN_BULK[how], 'sh', from, to, ...some], { timeoutMs: 120_000 }))))
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let run = runs.shift(); run; run = runs.shift()) await run().catch(() => undefined)
    }))
  },
  move: async (from, to) => {
    await $.fs.rename(from, to).catch(async (e: unknown) => {
      // Not from one volume to another in one step.
      if (!/EXDEV/.test(String((e as Error)?.message))) throw e
      await $.fs.remove(to).catch(() => undefined)
      await $.fs.copy(from, to)
      await $.fs.remove(from)
    })
  },
  remove: path => $.fs.remove(path),
  linksIn: async paths => {
    const found = new Map<string, string>()
    for (const some of isWindows ? [] : inParts(paths)) {
      const { stdout } = await $.process.run(['sh', '-c', 'for f do readlink "$f" || echo; done', 'sh', ...some]).catch(() => ({ stdout: '' }))
      String(stdout).split('\n').forEach((text, i) => some[i] && text && found.set(some[i]!, text))
    }
    return found
  },
  makeLink: async (text, path) => {
    const r = isWindows || !text ? undefined : await $.process.run(['ln', '-s', '--', text, path])
    if (r?.exitCode !== 0) throw new Error('it was a link, and bend-guard cannot make one here')
  },
  modes: async paths => {
    const found = new Map<string, string>()
    for (const some of isWindows ? [] : inParts(paths)) {
      // The `stat` of GNU, or else that of macOS and BSD.
      // A name can have line breaks in it, but none of these paths has two slashes.
      for (const format of [['-c', '%a %n//'], ['-f', '%Lp %N//']]) {
        const { stdout } = await $.process.run(['stat', ...format, ...some]).catch(() => ({ stdout: '' }))
        for (const m of String(stdout).matchAll(/^([0-7]+) (.+?)\/\/$/gms)) found.set(m[2]!, m[1]!)
        if (stdout) break
      }
    }
    return found
  },
  chmod: async modes => {
    for (const mode of isWindows ? [] : new Set(modes.values())) for (const some of inParts([...modes.keys()].filter(p => modes.get(p) === mode))) await $.process.run(['chmod', mode, ...some])
  },
})
// A command line has room for so many paths.
const inParts = (paths: readonly string[], size = 1000): string[][] => Array.from({ length: Math.ceil(paths.length / size) }, (_, i) => paths.slice(i * size, (i + 1) * size))

// With the folder, the other folder and the names. A copy has the rights that $.fs.copy gives.
const TO_FOLDER = 'umask 077; cd "$1" && mkdir -p "$2" && to=$2 && shift 2 &&'
const IN_BULK = {
  copy: `${TO_FOLDER} { cp -p -- "$@" "$to/"; cd "$to" && chmod -- u=rw,go= "$@"; }`,
  move: `${TO_FOLDER} mv -f -- "$@" "$to/"`, // over a link, not through it
  take: `${TO_FOLDER} mv -f -- "$@" "$to/"`,
}
function inBulkOnWindows($: any, how: 'copy' | 'move' | 'take', from: string, to: string, names: readonly string[]): (() => Promise<unknown>)[] {
  const [source, target] = [from, to].map(p => p.replace(/\//g, '\\')) as [string, string]
  if (how !== 'move') {
    // robocopy takes a name with a dash in front for an option. A command line has room for
    // 32,767 characters.
    const those = names.filter(n => !n.startsWith('-'))
    return inParts(those, Math.floor(24_000 / Math.max(...those.map(n => n.length + 3)))).map(some => () => $.process.run(['robocopy', source, target, ...some, ...ROBOCOPY, ...(how === 'take' ? ['/MOV'] : [])], { timeoutMs: 120_000 }))
  }
  // robocopy moves a file in two steps, so that others could read half of it. The `move` of
  // cmd takes no list of names: it is for a folder that holds nothing else. The paths stand
  // in variables, because a % or & in them would mean something on the command line.
  return [async () => {
    const all = new Set(names)
    if ((await $.fs.list(from)).every((e: any) => all.has(e.name))) await $.process.run(['cmd', '/d', '/v:on', '/c', 'mkdir !TARGET! 2>nul & move /y !SOURCE! !TARGET!'], { timeoutMs: 120_000, env: { SOURCE: `"${source}\\*"`, TARGET: `"${target}\\"` } })
  }]
}

async function begin($: any): Promise<Guards> {
  isWindows = (await $.session.info().catch(() => undefined))?.platform === 'windows'
  const home = slashes(String((isWindows ? await $.env.get('USERPROFILE') : await $.env.get('HOME')) ?? ''))
  const config = await $.env.get('CLAUDE_CONFIG_DIR')
  own = `${config ? slashes(String(config)) : `${home}/.claude`}/bend-guard`
  // Two windows can go on with the same conversation.
  id = `${String((await $.session.id().catch(() => '')) || 'session').slice(0, 8)}-${(await $.clock.now()).toString(36)}`
  return makeGuards({
    disk: diskOf($),
    steps: checker['Repair.steps'],
    own,
    home,
    isWindows,
    id,
    now: () => $.clock.now(),
    // merge-tree ends with 1 when it finds a conflict.
    git: (folder, args, more) => $.process.run(['git', '-C', folder, ...args], { timeoutMs: 20_000, ...more }).then((r: any) => {
      if (r.isStdoutTruncated) throw new Error('more than Claude Code hands over')
      return r.exitCode === 0 || (r.exitCode === 1 && args.includes('merge-tree')) ? String(r.stdout) : undefined
    }),
  })
}

// The guards of the session, where it works.
async function guardsHere($: any): Promise<Guard[]> {
  guards ??= await begin($)
  root = slashes(String((await $.session.root()) ?? ''))
  const here = await guards.at([root])
  await setGitEnv($, here)
  if (guards.fault()) once($, `${guards.fault()}`)
  return here
}
// And those of a call: where it works (an agent can have a worktree of its own), and
// where the file is that it names.
async function guardsOf($: any, input: Record<string, unknown> = {}): Promise<Guard[]> {
  const here = await guardsHere($)
  const file = slashes(String(input.file_path ?? input.notebook_path ?? input.path ?? ''))
  const there = await guards!.at([root, await cwdOf($), ...(/^(\/|[A-Za-z]:\/)/.test(file) ? [file.slice(0, file.lastIndexOf('/'))] : [])], typeof input.command === 'string' ? input.command : '')
  return [...new Set([...here, ...there])]
}
const cwdOf = async ($: any): Promise<string> => slashes(String((await $.session.cwd().catch(() => undefined)) ?? root))

// -------------------------------------------------------------- pushes by git

let lastEnv: string | undefined
// Where git takes its hooks from, while a push rule is in force. Each session has a folder
// of its own: before git 2.54, a program that installs hooks writes there.
let hooks: { folder: string; version: string } | undefined

async function setGitEnv($: any, here: readonly Guard[]): Promise<void> {
  const isPush = (r: Rule): boolean => r.kind === 'NoPushTo' || r.kind === 'NoForcePush'
  const those = here.filter(g => g.isOn && g.rules.some(isPush))
  const rules = those.flatMap(g => g.rules.filter(isPush))
  const outer = those.at(-1)?.project.root ?? ''
  const key = JSON.stringify([outer, rules])
  if (key === lastEnv) return
  lastEnv = key
  if (rules.length > 0) {
    const version = await $.process.run(['git', '--version']).then((r: any) => String(r.stdout), () => '')
    hooks = { folder: `${own}/git-hooks/${id}`, version }
    await keepGitHooks($, true).catch(e => once($, `The hooks for git could not be made, so a push that a program starts is not checked: ${reason(e)}`))
    const env = gitEnv({ GIT_CONFIG_PARAMETERS: await $.env.get('GIT_CONFIG_PARAMETERS') }, hooks.folder, outer, rules, version)
    // Each name has to be spelled here: Claude Code gives a plugin no other.
    await $.env.set('GIT_CONFIG_PARAMETERS', env.GIT_CONFIG_PARAMETERS)
    await $.env.set('BEND_GUARD_NO_PUSH', env.BEND_GUARD_NO_PUSH)
    await $.env.set('BEND_GUARD_NO_FORCE', env.BEND_GUARD_NO_FORCE)
    await $.env.set('BEND_GUARD_ROOT', env.BEND_GUARD_ROOT)
  } else if ((await $.env.get('BEND_GUARD_ROOT')) !== undefined) {
    // The hook stays where it is and is told to refuse nothing.
    await $.env.set('BEND_GUARD_NO_PUSH', '')
    await $.env.set('BEND_GUARD_NO_FORCE', '')
  }
}

// True: a program had put hooks of its own there.
async function keepGitHooks($: any, isFirst = false): Promise<boolean> {
  if (!hooks) return false
  const isChanged = await keepHooks(diskOf($), slashes(String($.plugin.root)), hooks.folder, hooks.version)
  // git skips a hook that may not be run, and a copy of the plugin can lose that bit.
  if (!isWindows && (isFirst || isChanged)) await $.process.run(['chmod', '-R', 'a+rx', hooks.folder]).catch(() => undefined)
  return isChanged
}

// -------------------------------------------------------- one call, one guard

const META = new Set(['tool', 'tool_use_id', 'agentId', 'consent', 'requestMeta'])
const inputOf = (e: any): Record<string, unknown> => Object.fromEntries(Object.entries(e).filter(([k]) => !META.has(k)))
const nameOf = (tool: string, input: Record<string, unknown>): string => (typeof input.command === 'string' ? `"${short(input.command)}"` : tool)

function meaningOf(g: Guard, tool: string, input: Record<string, unknown>, cwd: string): BendMeaning {
  try {
    return checker['Policy.meaning'](bendCall(tool, input, { ...g.around, cwd }))
  } catch {
    return { $: 'Unknown', why: '', known: { $: 'Nil' } }
  }
}
const changesFiles = (m: BendMeaning): boolean => actionsOf(m).some(a => /^(Write|WriteTree|Delete|DeleteTree|MoveFrom|MakeDir)$/.test(a.$))

// What the checker says to a call that it can read. One that it cannot is watched.
function refusal(g: Guard, tool: string, input: Record<string, unknown>, cwd: string): string | undefined {
  if (typeof input.command === 'string' && input.command.length > READABLE) return undefined
  try {
    const v = checker['Policy.decide'](bendCall(tool, input, { ...g.around, cwd }))
    return v.$ === 'Deny' ? v.reason : undefined
  } catch {
    return undefined
  }
}

const log = async ($: any, g: Guard, what: string, text: string): Promise<void> => writeLog(diskOf($), own, id, await $.clock.now(), g, what, text)
const said = (changes: readonly Change[]): string => changes.map(c => `${c.path} ${c.what}${c.failed ? ' FAILED' : ''}`).join(', ')

async function tell($: any, g: Guard, changes: readonly Change[], what: string, open?: Open): Promise<void> {
  $.ui.log(putBack(changes, what, open))
  await log($, g, 'put back', `${what}: ${said(changes)}`)
}

// The look before a call.
async function open($: any, g: Guard, signal?: AbortSignal): Promise<Watched> {
  try {
    const o = await g.watch.before(() => signal?.aborted === true)
    if (o.uncovered.length > 0) once($, `No copy could be made of ${names(o.uncovered)}, so it would not be put back.`)
    const edits = o.learned.filter(p => p !== RULES)
    if (edits.length > 0) once($, `${names(edits)} changed since the last command. It is taken for your own edit.`)
    if (edits.length < o.learned.length) once($, OUTDATED)
    if (o.repaired.length > 0) await tell($, g, o.repaired, 'an earlier command')
    return [{ guard: g, open: o }]
  } catch (e) {
    if (!signal?.aborted) once($, `The protected files could not be looked at, so what this command does to them is not put back now: ${reason(e)}`)
    return []
  }
}

// The look after it. What Claude is told, when something was put back.
async function close($: any, watched: Watched, what: string, how: string, signal?: AbortSignal): Promise<string[]> {
  return (await Promise.all(watched.map(async ({ guard, open }) => {
    try {
      if (!guards!.isOn(guard)) {
        await guard.watch.leave(open)
        return []
      }
      const changes = await guard.watch.after(open, () => signal?.aborted === true)
      if (open.unclear.length > 0) once($, `${names(open.unclear)} changed while another command was still running. When that one ends, it is put back, unless git has brought it. If it was your own edit: /bend-guard keep`)
      const notes = [...(open.commits.length > 0 ? [inCommits(guard, open.commits, changes.length > 0)] : []), ...(open.unstaged.length > 0 ? [inIndex(guard, open.unstaged)] : [])]
      if (open.unstaged.length > 0) $.ui.log(`Took a change of ${names(open.unstaged)} out of git's index, staged while ${what} ran.`)
      if (changes.length === 0) {
        for (const note of notes) await log($, guard, 'commit', note)
        return notes
      }
      await tell($, guard, changes, what, open)
      const conflict = open.conflicts.length > 0 ? `\ngit has left a conflict in ${names(open.conflicts)}. It stands as before, without the change of the other side, and only the user can put the two versions together. Tell them before you go on with git.` : ''
      return [report(guard, changes, how) + conflict, ...notes]
    } catch (e) {
      if (signal?.aborted) {
        stopped.push({ what, watched: [{ guard, open }] })
        return []
      }
      const text = `After ${what}: ${reason(e)}`
      once($, text)
      return [`bend-guard: ${text}`]
    }
  }))).flat()
}

// The call that went on in the background is over.
async function settle($: any, call: string): Promise<string[]> {
  const r = running.get(call)
  running.delete(call)
  await guards!.refresh()
  return r ? close($, r.watched, r.what, `while ${r.what} ran in the background, protected files were changed.`) : []
}

async function settleStopped($: any): Promise<void> {
  if (stopped.length === 0) return
  await guards!.refresh()
  for (let s = stopped.shift(); s; s = stopped.shift()) late.push(...(await close($, s.watched, s.what, `the user stopped ${s.what}. Until then it had changed protected files.`)))
}

// ------------------------------------------------------------------ the hooks

async function deskOf($: any): Promise<Desk> {
  await guardsHere($)
  return { guards: guards!, here: () => guardsHere($), own, root, disk: diskOf($) }
}
// Said when the next session starts: at the end of this one nobody sees it.
const untold = (): string => `${own}/kept/${slugOf(root)}/untold.txt`

export const register: Register = on => {
  on('session.start', async ($: any, e: any, next: any) => {
    await $.command.register({ name: 'bend-guard', description: 'The rules of this project that bend-guard enforces', argumentHint: 'on|off|keep|yes|forget', immediate: true }).catch(() => undefined)
    const disk = diskOf($)
    const [here, ...outer] = await guardsHere($)
    for (const g of [here, ...outer]) {
      const hint = await greeting(disk, root, g)
      if (hint) once($, hint)
    }
    // Each edit of the rules is refused. When this one is not, the checker cannot place the folder.
    if (here && !refusal(here, 'Edit', { file_path: `${here.root}/${RULES}` }, here.root)) once($, `The names of files in ${here.root} cannot be read, so a call that breaks a rule is not refused before it runs. What it changes is still put back.`)
    const text = here && (await disk.read(untold()))
    if (text) {
      $.ui.log(text)
      await disk.remove(untold())
    }
    if (!isBeating) {
      isBeating = true
      $.clock.every(BEAT, () => guards?.beat())
      void guards!.tidy().catch(() => undefined)
    }
    return next(e)
  }).catch(($: any, e: any, next: any) => next(e))

  on('tool.call', async ($: any, e: any, next: any) => {
    const tool = String(e.tool)
    const input = inputOf(e)
    const file = slashes(String(input.file_path ?? ''))
    if (/^(Write|Edit)$/.test(tool) && file.endsWith(`/${DRAFT}`)) return offer($, await deskOf($), file, await next(e))
    const here = await guardsOf($, input)
    if (here.length === 0) return next(e)

    const what = nameOf(tool, input)
    const cwd = await cwdOf($)
    for (const g of here) {
      const why = refusal(g, tool, input, cwd)
      if (!why) continue
      await log($, g, g.isOn ? 'refused' : 'would refuse', `${what}: ${why}`)
      if (g.isOn) return { deny: `${why}${cited(g.project, why)} Only the user can make an exception: with /bend-guard off, and /bend-guard on afterwards.` }
    }
    const active = here.filter(g => g.isOn)
    if (active.length === 0) return next(e)
    for (const g of active) {
      await guards!.readSecrets(g).catch(err => once($, `${reason(err)}`))
      if (g.unread.length > 0) once($, `${names(g.unread)} cannot be read by bend-guard, so what stands there is not blanked in what Claude sees.`)
    }
    const clean = (r: any): any => active.reduce((r, g) => (!r || typeof r !== 'object' || 'deny' in r ? r : { ...r, ...(typeof r.text === 'string' ? { text: blank(r.text, g.known) } : {}), ...('result' in r ? { result: blank(r.result, g.known) } : {}) }), r)
    if (QUIET.test(tool)) return clean(await next(e))

    await settleStopped($)
    const watched = (await Promise.all(active.map(g => open($, g, next.signal)))).flat()
    // Now for this call, and again after it: a program in the background can come between.
    let hasInstalled = await keepGitHooks($).catch(() => false)
    let r: any
    let notes: string[] = []
    try {
      r = await next(e)
    } finally {
      if (next.signal?.aborted) stopped.push({ what, watched })
      else {
        const task = r?.result?.backgroundTaskId ?? (tool === 'Monitor' ? r?.result?.taskId : undefined)
        const isListChanged = await guards!.refresh().catch(() => false)
        if (typeof task === 'string') running.set(String(e.tool_use_id), { task, what, watched })
        else notes = await close($, watched, what, 'protected files were changed while this ran.', next.signal)
        hasInstalled = (await keepGitHooks($).catch(() => false)) || hasInstalled
        if (hasInstalled) notes.push('bend-guard: a program tried to install git hooks, and they are not installed. The user can run the installer in their own terminal.')
        if (isListChanged) notes.push("bend-guard: the list of the approved rules was changed while this ran. It has been put back; only the user changes it, with /bend-guard.")
      }
    }
    const reminding = active.find(g => g.rules.some(x => x.kind === 'Remind'))
    if (e.agentId === undefined && reminding) record(turn, tool, input, r?.isError === true || 'deny' in (r ?? {}), changesFiles(meaningOf(reminding, tool, input, cwd)))
    return notes.length > 0 ? { ...clean(r), context: [...(r?.context ?? []), ...notes] } : clean(r)
    // When this fails after the call, what it answered was not looked through.
  }).catch(($: any, e: any, next: any) => (next.called && guards?.hasSecrets() ? { deny: 'bend-guard: the answer of this call could not be looked through for what may not be read.' } : next(e)))

  on('tool.check', async ($: any, e: any, next: any) => {
    if (!guards?.hasAsks()) return next(e)
    const input = e.input && typeof e.input === 'object' ? e.input : {}
    const cwd = await cwdOf($)
    for (const g of await guardsOf($, input)) {
      const why = g.isOn ? await askFirst(g.rules, input, () => meaningOf(g, String(e.tool), input, cwd), g.root, async name => (await diskOf($).stat(`${g.root}/${name}`)) !== undefined) : undefined
      if (!why) continue
      const below = await next(e)
      if (below?.decision === 'deny') return below
      const canAsk = e.agentId === undefined && (e.approver === 'person' || e.approver === 'host')
      // Not every dialog shows the reason.
      if (canAsk) $.ui.log(why.replace(/^bend-guard: /, ''))
      return canAsk ? { decision: 'ask', reason: why } : { decision: 'deny', reason: `${why} Nobody can be asked here. ${e.agentId === undefined ? 'Tell the user what you would do.' : 'Leave it to the main session.'}` }
    }
    return next(e)
  }).catch(($: any, e: any, next: any) => next(e))

  // What stands in no result of a tool: messages of agents, output of the background,
  // files that the user attaches with @ and commands that they run with !. What the user
  // or Claude has written is not touched.
  on('session.append', async ($: any, e: any, next: any) => {
    const content = e.message?.content
    if (content === undefined || !guards || (/^(composer|bridge|slack-ping|sdk|model)$/.test(e.origin?.kind) && !/<bash-std(out|err)>/.test(JSON.stringify(content)))) return next(e)
    const active = (await guards.at([root])).filter(g => g.isOn)
    for (const g of active) await guards.readSecrets(g).catch(() => undefined)
    const out = active.reduce((c, g) => blank(c, g.known), content)
    return next(out === content ? e : { ...e, message: { ...e.message, content: out } })
  }).catch(($: any, e: any, next: any) => next(e))

  on('prompt.submit', async ($: any, e: any, next: any) => {
    await settleStopped($)
    // Claude Code reports a call in the background as ended.
    const ended = e.origin?.kind === 'task-notification' ? [...String(e.text).matchAll(/<tool-use-id>([^<]+)<\/tool-use-id>/g)] : []
    const notes = [...late.splice(0), ...(await Promise.all(ended.map(m => settle($, m[1]!)))).flat()]
    return next(notes.length > 0 ? { ...e, context: [...(e.context ?? []), ...notes] } : e)
  }).catch(($: any, e: any, next: any) => next(e))

  // Esc. The program takes a moment to end.
  on('session.stop', async ($: any, e: any, next: any) => {
    for (const ms of [500, 2000, 6000]) $.clock.after(ms, () => void settleStopped($).catch(() => undefined))
    return next(e)
  }).catch(($: any, e: any, next: any) => next(e))

  on('classic.Stop', async ($: any, e: any, next: any) => {
    const live = new Set((e.background_tasks ?? []).map((t: any) => t.id))
    if (e.background_tasks) for (const [call, r] of running) if (!live.has(r.task)) await settle($, call)
    const here = guards ? await guards.at([root]) : []
    const text = reminder(here.flatMap(g => (g.isOn ? g.rules : [])), turn)
    turn = newTurn()
    const r = await next(e)
    // Claude reads it and goes on.
    return text && !r?.block ? { ...r, block: text } : r
  }).catch(($: any, e: any, next: any) => next(e))

  on('session.end', async ($: any, e: any, next: any) => {
    // The process goes on, and with it what runs in the background.
    if (/^(clear|resume)$/.test(e.reason)) return next(e)
    // Whoever has switched it off: the user knows.
    if (e.reason === 'unload' && (await guardsHere($)).some(g => g.isOn)) $.ui.log('bend-guard is switched off, so the rules are no longer enforced in this session.')
    await settleStopped($)
    const notes: string[] = []
    for (const [call, r] of [...running]) if ((await settle($, call)).length > 0) notes.push(r.what)
    if (notes.length > 0) await diskOf($).write(untold(), `When the last session ended, protected files were put back that had changed while ${notes.join(' and ')} ran. Which ones: /bend-guard. If that was your own edit: /bend-guard keep`)
    await guards?.end(hooks?.folder)
    return next(e)
  }).catch(($: any, e: any, next: any) => next(e))

  on('command.run', { command: 'bend-guard' }, async ($: any, e: any) => ({ text: await answer($, await deskOf($), String(e.args ?? '').trim().toLowerCase(), e.origin) })).catch(() => ({ text: 'The command failed. Try it again.' }))
}
