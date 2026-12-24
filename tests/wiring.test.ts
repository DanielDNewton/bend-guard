// The plugin as a whole, with a world in memory beneath it (lib/world.ts).
import { expect, test } from 'claude-code/testing'

import { approvedText } from '../hooks/rules.ts'
import type { Line } from '../hooks/types.ts'
import { HOME, KEY, LINES, OWN, ROOT, RULES, type World, isWindows, native, projectOf, world } from './lib/world.ts'

const START = { cwd: ROOT, surface: 'terminal', isInteractive: true }
const PERSON = { kind: 'composer' }
const bash = (command = 'x') => ({ tool: 'Bash', command })
// A program that the checker cannot read, and what it does.
const program = async ($: any, w: World, act: (w: World) => any, more: object = {}) => {
  w.tool = () => act(w)
  const r = await $.tool.call({ ...bash('./job.sh'), ...more })
  w.tool = () => ({})
  return r
}
const heard = (r: any): string => (r.context ?? []).join('\n')
const command = async ($: any, args = '', origin: any = PERSON): Promise<string> => (await $.command.run({ command: 'bend-guard', args, origin })).text
const damage = (w: World) => w.disk.put(`${ROOT}/specs/a.md`, 'damage')
const spec = (w: World) => w.disk.get(`${ROOT}/specs/a.md`)

test('without approved rules nothing happens, and the user is told that rules are waiting', async ($: any, on: any) => {
  const w = world(on, { approved: [] })
  await $.session.start(START)
  const r = await program($, w, damage)
  expect([heard(r), spec(w), Object.keys(w.disk.all(`${HOME}/.claude`))]).toEqual(['', 'damage', []])
  expect(w.said).toEqual([expect.stringContaining('not in force yet')])
  expect(await command($)).toContain('No rules are in force here')
})

test('the user is told when the checker cannot place the folder of the project', async ($: any, on: any) => {
  if (!isWindows) return // there is no such folder elsewhere
  const root = '//server/share/app'
  const w = world(on, { root, approved: [projectOf(LINES, { root })] })
  await $.session.start(START)
  expect(w.said.at(-1)).toContain('cannot be read, so a call that breaks a rule is not refused')
})

test('a call that breaks a rule does not run, and the line of the rules is named', async ($: any, on: any) => {
  const w = world(on)
  await $.session.start(START)
  for (const call of [{ tool: 'Edit', file_path: `${ROOT}/specs/a.md`, old_string: 'a', new_string: 'b' }, { tool: 'Write', file_path: native(`${ROOT}/build/new.js`), content: 'x' }, { tool: 'Read', file_path: `${ROOT}/.env` }]) expect([call.tool, (await $.tool.call(call)).deny]).toEqual([call.tool, expect.stringMatching(/^bend-guard: .*\(BEND_RULES.md line \d: "Never.*\/bend-guard off/)])
  expect(w.ran.length).toBe(0)
  expect(w.disk.get(`${OWN}/log.tsv`)!.split('\n').length).toBe(4)
  expect((await $.tool.call({ tool: 'Edit', file_path: `${ROOT}/src/x.js`, old_string: 'x', new_string: 'y' })).deny).toBeUndefined()
})

test('what a program changes is put back, and Claude, the user and the log know it', async ($: any, on: any) => {
  const w = world(on)
  await $.session.start(START)
  await $.tool.call(bash())
  const r = await program($, w, () => (damage(w), w.disk.put(`${ROOT}/build/out.js`, 'built'), w.disk.put(`${ROOT}/BEND_RULES.md`, 'none')))
  expect([spec(w), w.disk.get(`${ROOT}/build/out.js`), w.disk.get(`${ROOT}/BEND_RULES.md`)]).toEqual(['the truth', 'built', RULES])
  expect(heard(r)).toContain('specs/a.md was changed (BEND_RULES.md line 1: "Never change `specs/`.")')
  expect(heard(r)).toContain("BEND_RULES.md was changed (only the user changes bend-guard's rules)")
  expect(w.said.at(-1)).toContain('/bend-guard keep')
  expect(w.disk.get(`${OWN}/log.tsv`)).toContain('"./job.sh": ')
  expect(heard(await $.tool.call(bash()))).toBe('')
})

test('an MCP tool, an agent and a call that fails are watched too', async ($: any, on: any) => {
  const w = world(on)
  await $.session.start(START)
  for (const more of [{ tool: 'mcp__files__write', path: 'x' }, { agentId: 'a1' }]) {
    expect(heard(await program($, w, damage, more))).toContain('specs/a.md was changed')
    expect(spec(w)).toBe('the truth')
  }
  const r = await program($, w, () => (damage(w), { isError: true, text: 'no' }))
  expect([r.isError, heard(r).includes('specs/a.md'), spec(w)]).toEqual([true, true, 'the truth'])
})

test('what may not be read is blanked in results, objects and messages', async ($: any, on: any) => {
  const w = world(on)
  await $.session.start(START)
  const r = await program($, w, () => ({ text: `the key is ${KEY}`, result: { stderr: `KEY=${KEY}`, list: [{ deep: `x${KEY}x` }] } }))
  expect([JSON.stringify(r).includes(KEY.slice(0, 12)), r.text]).toEqual([false, 'the key is [.env: not for Claude]'])
  // A key that the user has written since.
  const next = 'pW3nT8vB5xK1rM7gD2hF9jL4sQ'
  w.disk.at.now += 5
  w.disk.put(`${ROOT}/.env`, `KEY=${next}\n`)
  expect((await program($, w, () => ({ text: next }))).text).toBe('[.env: not for Claude]')
  const quiet = (await (w.tool = () => ({ text: next }), $.tool.call({ tool: 'Grep', pattern: 'x', path: `${ROOT}/src` }))).text
  expect(quiet).toBe('[.env: not for Claude]')
  const append = async (origin: object, door = 'tool-result') => (await $.session.append({ message: { type: 'user', role: 'user', content: [{ type: 'text', text: `it is ${next}` }] }, door, origin, uuid: 'u' })).message.content[0].text
  expect(await append({ kind: 'tool', tool: 'Agent' })).toBe('it is [.env: not for Claude]')
  // The user can say what they want.
  expect(await append({ kind: 'composer' }, 'prompt')).toBe(`it is ${next}`)
})

test('a call in the background is settled when it ends, however that is heard', async ($: any, on: any) => {
  const w = world(on)
  await $.session.start(START)
  const begin = (id: string) => program($, w, () => ({ result: { [id === 'three' ? 'taskId' : 'backgroundTaskId']: `task-${id}` } }), { tool_use_id: id, ...(id === 'three' ? { tool: 'Monitor' } : {}) })
  const ends: [string, () => Promise<any>][] = [
    ['one', () => $.prompt.submit({ text: '<task-notification><tool-use-id>one</tool-use-id></task-notification>', wait: false, origin: { kind: 'task-notification' } })],
    ['two', () => $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: 'task-other' }] })],
    ['three', () => $.session.end({ reason: 'prompt_input_exit', sessionId: 'x' })],
  ]
  for (const [id, end] of ends) {
    expect(heard(await begin(id))).toBe('')
    damage(w)
    if (id === 'two') await $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: 'task-two' }] })
    expect([id, spec(w)]).toEqual([id, 'damage'])
    const r = await end()
    expect([id, spec(w)]).toEqual([id, 'the truth'])
    if (id === 'one') expect(heard(r)).toContain('ran in the background')
  }
  // Nobody saw what was said at the end of the session.
  await $.session.start(START)
  expect(w.said.at(-1)).toContain('When the last session ended')
  const n = w.said.length
  await $.session.start(START)
  expect(w.said.length).toBe(n)
})

test('after /clear what runs in the background goes on', async ($: any, on: any) => {
  const w = world(on)
  await $.session.start(START)
  await program($, w, () => ({ result: { backgroundTaskId: 't' } }), { tool_use_id: 'one' })
  await $.session.end({ reason: 'clear', sessionId: 'x' })
  damage(w)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] })
  expect(spec(w)).toBe('the truth')
  // The plugin is switched off in the middle of a session.
  await $.session.end({ reason: 'unload', sessionId: 'x' })
  expect(w.said.at(-1)).toContain('no longer enforced')
})

test("the user's edit while something runs in the background can be kept", async ($: any, on: any) => {
  const w = world(on)
  await $.session.start(START)
  await program($, w, () => ({ result: { backgroundTaskId: 't' } }), { tool_use_id: 'one' })
  w.disk.put(`${ROOT}/specs/a.md`, 'an edit')
  await $.tool.call(bash())
  expect(w.said.at(-1)).toContain('specs/a.md changed while another command was still running')
  expect(await command($, 'keep')).toContain('specs/a.md')
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] })
  expect(spec(w)).toBe('an edit')
  await program($, w, damage)
  expect(spec(w)).toBe('an edit')
})

const ASKS: Line[] = [
  { line: 1, text: 'a', rules: [{ kind: 'AskInstall' }] },
  { line: 2, text: 'b', rules: [{ kind: 'Remind', command: 'npm test' }] },
]
test('the user is asked before an install; where nobody can be asked it is refused', async ($: any, on: any) => {
  const w = world(on, { approved: [projectOf(ASKS)] })
  await $.session.start(START)
  const check = (command: string, more: object = {}) => $.tool.check({ tool: 'Bash', input: { command }, approver: 'person', ...more })
  expect((await check('npm install left-pad')).decision).toBe('ask')
  expect((await check('npm install left-pad', { approver: 'host' })).decision).toBe('ask')
  expect((await check('npm install left-pad', { agentId: 'a1' })).decision).toBe('deny')
  for (const [command, name] of [['npm i -D typescript', 'typescript'], ['yarn add -W @types/node', '@types/node'], ['pip install -r base.txt "flask>=3" 2>&1 | tail -3', 'flask>=3'], ['cd app && npm install --prefix web $PKG', '$PKG'], ['sudo CI=1 apt-get install -y curl', 'curl'], ['poetry add requests', 'requests']]) {
    const r = await check(command!)
    expect([command, r.decision, r.reason]).toEqual([command, 'ask', expect.stringContaining(`installs ${name},`)])
  }
  expect(w.said.at(-1)).toContain('BEND_RULES.md asks you first')
  for (const free of ['npm install', 'git commit -m "docs: say npm install express is needed"', 'npm install 2>&1 | tail', 'npm install > log.txt', 'npm install # all', 'npm install --prefix web', 'npm i -w web && npm test', 'pip install -r requirements.txt', 'pip install -e .', 'npm test', 'echo npm install']) expect([free, (await check(free)).decision]).toEqual([free, 'allow'])
  expect(w.asked).toEqual([])
  w.below = { decision: 'deny', reason: 'no' }
  expect(await check('npm install left-pad')).toEqual({ decision: 'deny', reason: 'no' })
})

test('the user is asked before a new folder at the top, and not for a branch, a copy or a folder further down', async ($: any, on: any) => {
  world(on, { approved: [projectOf([{ line: 1, text: 'Ask before you make a new top-level folder.', rules: [{ kind: 'AskNewFolder' }] }])] })
  await $.session.start(START)
  const check = async (tool: string, input: object) => (await $.tool.check({ tool, input, approver: 'person' })).decision
  for (const command of ['mkdir lib', 'mkdir -p lib/deep', 'echo x > lib/a.txt']) expect([command, await check('Bash', { command })]).toEqual([command, 'ask'])
  expect(await check('Write', { file_path: `${ROOT}/lib/a.js`, content: 'x' })).toBe('ask')
  for (const command of ['git checkout lib', 'cp a.txt b.txt', 'mkdir -p src/lib', 'mkdir ../lib', 'touch a.txt']) expect([command, await check('Bash', { command })]).toEqual([command, 'allow'])
  for (const file of ['a.js', 'src/a.js']) expect([file, await check('Write', { file_path: `${ROOT}/${file}`, content: 'x' })]).toEqual([file, 'allow'])
})

test('Claude is reminded when files changed and the command did not run after that', async ($: any, on: any) => {
  const w = world(on, { approved: [projectOf(ASKS)] })
  await $.session.start(START)
  // What Claude reads when it wants to end its turn; then it goes on.
  const end = async () => (await $.classic.Stop({ stop_hook_active: false, background_tasks: [] })).block
  const edit = (more: object = {}) => $.tool.call({ tool: 'Edit', file_path: `${ROOT}/src/x.js`, old_string: 'x', new_string: 'y', ...more })
  expect(await end()).toBeUndefined()
  await edit({ agentId: 'a1' })
  expect(await end()).toBeUndefined()
  await edit()
  expect(await end()).toBe('bend-guard: files were changed, and `npm test` did not run after that. BEND_RULES.md asks for it.')
  expect(await end()).toBeUndefined()
  for (const run of ['npm test', 'npm test 2>&1 | tail -5', 'CI=1 npm test; echo "ends with $?"', 'echo x > src/y.js && npm test']) {
    await edit()
    await $.tool.call(bash(run))
    expect([run, await end()]).toEqual([run, undefined])
  }
  for (const after of [() => edit(), () => $.tool.call(bash('sed -i s/a/b/ src/x.js'))]) {
    await $.tool.call(bash('npm test'))
    await after()
    expect(await end()).toContain('`npm test`')
  }
  await edit()
  w.tool = () => ({ isError: true })
  await $.tool.call(bash('npm test'))
  expect(await end()).toContain('`npm test`')
  // Declined by the user, so nothing was changed.
  await $.tool.call(bash('mkdir lib'))
  expect(await end()).toBeUndefined()
})

// ---------------------------------------------------------------- approving

const DRAFT = `${ROOT}/BEND_RULES.draft.json`
const write = ($: any, w: World, lines: unknown = LINES) => {
  w.tool = e => void w.disk.put(e.file_path, e.content)
  return $.tool.call({ tool: 'Write', file_path: DRAFT, content: JSON.stringify({ lines }) })
}

test('rules come into force with the yes of the user, and only then', async ($: any, on: any) => {
  const w = world(on, { approved: [] })
  await $.session.start(START)
  w.answer = 'No'
  expect(heard(await write($, w))).toContain('did not approve the rules')
  w.answer = 'not the second one'
  expect(heard(await write($, w))).toContain('and said: not the second one')
  expect(w.disk.get(`${OWN}/approved.json`)).toBeUndefined()
  expect(w.asked.at(-1)).toContain('1. Never change `specs/`.\n   specs/ stays as it is.')
  w.answer = 'Yes, switch them on'
  expect(heard(await write($, w))).toContain('The rules are in force. bend-guard has copied the 3 files')
  expect(w.disk.get(DRAFT)).toBeUndefined()
  await program($, w, damage)
  expect(spec(w)).toBe('the truth')
  expect(await command($)).toContain('The rules are in force.')
})

test('where nobody can be asked, the user says yes with the command, and nobody else can', async ($: any, on: any) => {
  const w = world(on, { approved: [] })
  await $.session.start(START)
  expect(await command($, 'yes')).toContain('no rules waiting')
  expect(heard(await write($, w))).toContain('/bend-guard yes')
  for (const origin of [{ kind: 'sdk' }, { kind: 'plugin', name: 'x' }, { kind: 'peer' }]) expect([origin, await command($, 'yes', origin)]).toEqual([origin, expect.stringContaining('Only the user')])
  expect(w.disk.get(`${OWN}/approved.json`)).toBeUndefined()
  expect(await command($)).toMatch(new RegExp(`^Rules for ${ROOT}[^]*These rules wait for your yes: /bend-guard yes$`))
  expect(await command($, 'yes')).toMatch(/1. Never change `specs\/`[^]*The rules are in force\./)
  expect(await command($)).toMatch(/The rules are in force. To switch them off: \/bend-guard off$/)
})

test('a draft with a fault, or for another folder, is not shown to the user', async ($: any, on: any) => {
  const [other, link] = isWindows ? ['D:/other', 'D:/link'] : ['/other', '/link']
  const w = world(on, { approved: [], files: { [`${other}/BEND_RULES.md`]: RULES } })
  await $.session.start(START)
  w.answer = 'Yes, switch them on'
  expect(heard(await write($, w, LINES.slice(1)))).toContain('Line 1 is not in the draft')
  w.tool = e => void w.disk.put(e.file_path, e.content)
  expect(heard(await $.tool.call({ tool: 'Write', file_path: native(`${other}/BEND_RULES.draft.json`), content: JSON.stringify({ lines: LINES }) }))).toContain(`does not work in ${other}`)
  expect([w.asked, w.disk.get(`${OWN}/approved.json`)]).toEqual([[], undefined])
  // The same folder by another name.
  w.disk.link(link, ROOT)
  w.disk.put(DRAFT, JSON.stringify({ lines: LINES }))
  w.tool = () => ({})
  expect(heard(await $.tool.call({ tool: 'Write', file_path: `${link}/BEND_RULES.draft.json`, content: 'x' }))).toContain('The rules are in force')
  expect(w.disk.get(`${OWN}/approved.json`)).toContain(`"${ROOT}"`)
})

// -------------------------------------------------------------- /bend-guard

test('the user switches the rules off and on, and takes a change that was put back', async ($: any, on: any) => {
  const w = world(on)
  await $.session.start(START)
  await program($, w, damage)
  expect(await command($)).toContain('- just now: put back specs/a.md\n')
  expect(await command($, 'keep')).toContain('Taken as your own, and protected like this from now on: specs/a.md')
  expect(spec(w)).toBe('damage')
  // The same with a whole folder, and with a file that was not there.
  w.disk.put(`${ROOT}/specs/deep/b.md`, 'b')
  await $.tool.call(bash())
  await program($, w, () => w.disk.rm(`${ROOT}/specs`))
  expect(spec(w)).toBe('damage')
  expect(await command($, 'keep')).toContain('protected like this from now on: specs/')
  expect(w.disk.all(`${ROOT}/specs`)).toEqual({})
  await program($, w, () => w.disk.put(`${ROOT}/specs/new/a.md`, 'new'))
  expect([w.said.at(-1), w.disk.all(`${ROOT}/specs`)]).toEqual([expect.stringMatching(/^Removed specs\/new\/a\.md, added while "\.\/job\.sh" ran\./), {}])
  expect(await command($, 'keep')).toContain('specs/new/a.md')
  expect(w.disk.get(`${ROOT}/specs/new/a.md`)).toBe('new')

  expect(await command($, 'off')).toContain('are off, in every session, until')
  await $.session.start(START)
  expect(w.said.at(-1)).toContain('are OFF')
  const r = await $.tool.call({ tool: 'Edit', file_path: `${ROOT}/specs/a.md`, old_string: 'a', new_string: 'b' })
  expect(r.deny).toBeUndefined()
  expect(w.disk.get(`${OWN}/log.tsv`)).toContain('would refuse')
  await program($, w, () => w.disk.put(`${ROOT}/specs/a.md`, 'written while they were off'))
  expect((await program($, w, () => ({ text: KEY }))).text).toBe(KEY)
  expect(await command($)).toContain('The rules are OFF')
  expect(await command($, 'on')).toContain('in force again')
  await program($, w, damage)
  expect(spec(w)).toBe('written while they were off')

  expect(await command($, 'offf')).toContain('There are: on, off')
  expect(await command($, 'forget')).toContain('no longer in force')
  await program($, w, damage)
  expect(spec(w)).toBe('damage')
})

test('nobody but the user switches anything', async ($: any, on: any) => {
  const w = world(on)
  await $.session.start(START)
  for (const word of ['off', 'forget', 'keep']) for (const origin of [{ kind: 'plugin', name: 'x' }, { kind: 'peer' }, { kind: 'sdk' }]) expect([word, await command($, word, origin)]).toEqual([word, expect.stringContaining('Only the user')])
  w.answer = 'Yes'
  expect(await command($, 'off', { kind: 'plugin', name: 'x' })).toContain('Only the user')
  expect(await command($, 'off', { kind: 'sdk' })).toContain('are off, in every session')
})

test('a program cannot switch the rules off in the list of the approved ones', async ($: any, on: any) => {
  const w = world(on)
  await $.session.start(START)
  for (const text of ['{}', approvedText([projectOf()]).replace('"on"', '"off"')]) {
    const r = await program($, w, () => (w.disk.put(`${OWN}/approved.json`, text), damage(w)))
    expect([heard(r).includes('list of the approved rules was changed'), spec(w), w.disk.get(`${OWN}/approved.json`)]).toEqual([true, 'the truth', approvedText([projectOf()])])
  }
})

test('a change of the rules in the middle of a session: the user hears that they have to be approved', async ($: any, on: any) => {
  const w = world(on)
  await $.session.start(START)
  await $.tool.call(bash())
  w.disk.at.now += 5
  w.disk.put(`${ROOT}/BEND_RULES.md`, `${RULES}5. Never change \`src/\`.\n`)
  await $.tool.call(bash())
  expect(w.said.at(-1)).toContain('has changed since you approved it. The approved rules stay in force.')
})

test('a commit that holds what was put back is named', async ($: any, on: any) => {
  const w = world(on, { files: { [`${ROOT}/.git/logs/HEAD`]: `${'0'.repeat(40)} ${'a'.repeat(40)} Ann <a@b.c> 1 +0000\tcommit (initial): one\n` } })
  await $.session.start(START)
  await $.tool.call(bash())
  // The new commit changes specs/a.md, and nobody has that version elsewhere.
  const [old, id, was] = ['a', 'b', 'c'].map(c => c.repeat(40))
  w.git = (args, stdin) => {
    if (args.includes('cat-file')) return stdin!.replace(/.+/g, asked => (asked.includes(':') ? (asked.startsWith(old!) ? was! : id!) : `${asked} missing`))
    if (args.includes('ls-files')) return `H 100644 ${id} 0\tspecs/a.md\0`
    if (args.includes('--raw')) return `\x01${id} ${old}\0:100644 100644 ${was} ${id} M\0specs/a.md\0`
    if (args.includes('--no-walk=unsorted')) return `${id}\x01${9999999999}\x01${old}\x01two`
    if (args.includes('hash-object')) return `${args.includes('--stdin-paths') ? id : was}\n`
    return args.includes('for-each-ref') ? id : ''
  }
  const r = await program($, w, () => (damage(w), w.disk.put(`${ROOT}/.git/logs/HEAD`, `${w.disk.get(`${ROOT}/.git/logs/HEAD`)}${'a'.repeat(40)} ${'b'.repeat(40)} Ann <a@b.c> 2 +0000\tcommit: two\n`)))
  expect([spec(w), heard(r), w.said.at(-1)]).toEqual(['the truth', expect.stringContaining('the commit bbbbbbb "two" changed specs/a.md (BEND_RULES.md line 1'), expect.stringContaining('The change is in the commit bbbbbbb "two" too.')])
})

test('git is told which pushes to refuse, and no more when the rule is gone', async ($: any, on: any) => {
  const w = world(on, { approved: [projectOf([{ line: 1, text: 'a', rules: [{ kind: 'NoPushTo', branch: 'main' }, { kind: 'NoForcePush' }] }])] })
  w.env.GIT_CONFIG_PARAMETERS = "'a.b=c'"
  await $.session.start(START)
  expect(w.env).toMatchObject({ GIT_CONFIG_PARAMETERS: expect.stringMatching(/^'a.b=c' .*core.hooksPath=.*bend-guard\/git-hooks\/one-sess/), BEND_GUARD_NO_PUSH: 'main', BEND_GUARD_NO_FORCE: '1', BEND_GUARD_ROOT: ROOT })
  const hook = `${/core.hooksPath=([^']+)/.exec(w.env.GIT_CONFIG_PARAMETERS!)![1]}/pre-push`
  expect(w.disk.get(hook)).toBe('hand on')
  // An installer of hooks writes into that folder.
  const r = await program($, w, () => w.disk.put(hook, 'its own'))
  expect([heard(r).includes('tried to install git hooks'), w.disk.get(hook)]).toEqual([true, 'hand on'])
  await command($, 'off')
  await $.tool.call(bash())
  expect(w.env).toMatchObject({ BEND_GUARD_NO_PUSH: '', BEND_GUARD_NO_FORCE: '' })
  await $.session.end({ reason: 'other', sessionId: 'x' })
  expect(Object.keys(w.disk.all(`${OWN}/git-hooks`))).toEqual([])
})

test('a look that fails stops no call, and what that one did is put back later', async ($: any, on: any) => {
  const w = world(on)
  await $.session.start(START)
  await $.tool.call(bash())
  const write = w.disk.write
  w.disk.write = async (path, ...more) => {
    if (path.includes('/open/')) throw new Error('ENOSPC')
    return write(path, ...more)
  }
  const r = await program($, w, damage)
  expect([w.ran.length, r.deny, w.said.at(-1)]).toEqual([2, undefined, expect.stringContaining('could not be looked at')])
  w.disk.write = write
  await $.tool.call(bash())
  expect([spec(w), w.said.at(-1)]).toEqual(['the truth', expect.stringContaining('Put back specs/a.md')])
})
