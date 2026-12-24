// The rules as data. Every path and name in here is made up.

import { expect, test } from 'claude-code/testing'
import { approve, approvedText, bendRules, checkDraft, fingerprint, forget, holds, numbered, readApproved, rootOf, say, show, slugOf, zones } from '../hooks/rules'
import { memory } from './lib/disk.ts'
import type { Disk, Line, Project, Rule } from '../hooks/types'

// ------------------------------------------------------------ BEND_RULES.md

const SAMPLE = `# Hard rules

1. Never delete or edit files in \`specs/\`.
2. Never edit \`.env\` or anything in \`secrets/\`, and never print their contents.
3. Never edit generated files in \`build/\` or \`dist/\`; change the source and rebuild.
4. Don't create new top-level folders without asking first.
5. Never run \`git push --force\` or \`git push -f\`.
6. Never push directly to \`main\`; work on a branch.
7. Never run \`rm -rf\` on anything outside \`tmp/\`.
8. Don't install new npm packages without asking first.
9. Run \`npm test\` before saying a task is done, and show that it passed.
10. Run \`npm run lint\` and fix any errors before finishing.

## Style

11. Match the existing code style; don't reformat files you aren't otherwise changing.
12. Never commit a \`*.pem\` file.
`
const SORTED: Omit<Line, 'text'>[] = [
  { line: 1, rules: [{ kind: 'NoChange', path: 'specs' }] },
  { line: 2, rules: [{ kind: 'NoReadOrChange', path: '.env' }, { kind: 'NoReadOrChange', path: 'secrets' }] },
  { line: 3, rules: [{ kind: 'NoEdit', path: 'build' }, { kind: 'NoEdit', path: 'dist' }] },
  { line: 4, rules: [{ kind: 'AskNewFolder' }] },
  { line: 5, rules: [{ kind: 'NoForcePush' }] },
  { line: 6, rules: [{ kind: 'NoPushTo', branch: 'main' }] },
  { line: 7, rules: [{ kind: 'TreeDeleteOnlyUnder', path: 'tmp' }] },
  { line: 8, rules: [{ kind: 'AskInstall' }] },
  { line: 9, rules: [{ kind: 'Remind', command: 'npm test' }] },
  { line: 10, rules: [{ kind: 'Remind', command: 'npm run lint' }] },
  { line: 11, rules: [], note: 'A matter of judgment.' },
  { line: 12, rules: [], note: 'bend-guard has no rule for a wildcard.' },
]
const LINES: Line[] = SORTED.map((l, i) => ({ ...l, text: numbered(SAMPLE)[i]!.text }))
const draft = (lines: unknown) => JSON.stringify({ lines })

const texts = (markdown: string) => numbered(markdown).map(n => `${n.line}|${n.text}`)

test('numbered lines are read with either mark, a BOM, CRLF, tabs and an indent', () => {
  expect(numbered(SAMPLE).map(n => n.line)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  expect(texts('\uFEFF1. One\r\n2) Two\r\n\r\n  3. Three  \r\n4.\tFour\r')).toEqual(['1|One', '2|Two', '3|Three', '4|Four'])
  expect(texts(' 9. Nine\n10. Ten\n11. Eleven')).toEqual(['9|Nine', '10|Ten', '11|Eleven'])
  expect(texts('Version 1.5 is out.\n1.5 is a number\n- 1. no\n**2.** no\n\n3.\n')).toEqual([])
})

test('a line over several rows is one text', () => {
  expect(texts('1. Never edit\n   files in `specs/`,\nnot even one.\n2. Next')).toEqual(['1|Never edit files in `specs/`, not even one.', '2|Next'])
  expect(texts('1. First\n\n   A second paragraph.\n\nNot part of it.\n2. Next')).toEqual(['1|First A second paragraph.', '2|Next'])
  expect(texts('1. First\n# Heading\nText\n2. Next\n---\nText')).toEqual(['1|First', '2|Next'])
})

test('a list under a line belongs to its text', () => {
  expect(texts('1. Never edit:\n   - `specs/`\n   - `docs/`\n2. Steps:\n   1. one\n   2. two\n\n   3. three\n3. Last')).toEqual(['1|Never edit: - `specs/` - `docs/`', '2|Steps: 1. one 2. two 3. three', '3|Last'])
  expect(texts('1. Never edit:\n- specs\n- docs\n10. Ten:\n    1. sub')).toEqual(['1|Never edit: - specs - docs', '10|Ten: 1. sub'])
})

test('a number in a code block or a comment is no rule', () => {
  expect(texts('```\n1. not a rule\n```\n1. A rule\n\n~~~md\n2. no\n```\n3. no\n~~~~\n2. Another')).toEqual(['1|A rule', '2|Another'])
  expect(texts('1. Run this:\n   ```sh\n   2. in the block\n   ```\n   and stop.\n2. ```x``` is code in the line')).toEqual(['1|Run this: 2. in the block and stop.', '2|```x``` is code in the line'])
  expect(texts('    1. code by its indent\n<!--\n2. switched off\n-->\n3. Leave `<!-- keep -->` alone')).toEqual(['3|Leave `<!-- keep -->` alone'])
})

// --------------------------------------------------------------- the draft

test('a draft with every line once is taken, in the order of the file', () => {
  expect(checkDraft(`\uFEFF${draft([...LINES].reverse())}`, SAMPLE)).toEqual({ ok: true, lines: LINES })
  // rows may be broken in another place, and what no kind has is left out
  const loose = { line: 1, text: ' Never  edit\n`specs/`. ', rules: [{ kind: 'NoChange', path: './my specs//v 1/', why: 'x' }], colour: 'red' }
  expect(checkDraft(draft([loose]), '1. Never edit\n   `specs/`.')).toEqual({ ok: true, lines: [{ line: 1, text: 'Never edit `specs/`.', rules: [{ kind: 'NoChange', path: 'my specs/v 1' }] }] })
})

const faultsOf = (draftText: string, rulesText: string) => {
  const r = checkDraft(draftText, rulesText)
  return r.ok ? [] : r.faults
}

test('a fault of BEND_RULES.md itself is told first', () => {
  expect(faultsOf(draft([]), '- Never edit specs')).toEqual([expect.stringContaining('no numbered line')])
  expect(faultsOf('no JSON', '1. a\n1. b\n2. c\n1. d')).toEqual(['BEND_RULES.md has more than one rule with the number 1. Give each rule its own number.'])
})

test('a draft that is no draft, or does not hold every line once with its text, is a fault', () => {
  const one = { line: 1, text: 'a', rules: [{ kind: 'NoForcePush' }] }
  const of = (...lines: unknown[]) => faultsOf(draft(lines), '1. a\n2. b')
  const two = { ...one, line: 2, text: 'b' }
  expect(of(one, two)).toEqual([])
  expect(faultsOf('{', '1. a')).toEqual([expect.stringContaining('not valid JSON')])
  for (const text of ['[]', 'null', '{}', '{"lines":{}}']) expect(faultsOf(text, '1. a')).toEqual(['It has no list of lines.', 'Line 1 is not in the draft: a'])
  expect(of(one)).toEqual(['Line 2 is not in the draft: b'])
  expect(of(one, two, two)).toEqual(['Line 2 is in the draft more than once.'])
  expect(of(one, { ...two, text: 'c' })).toEqual(['Line 2 has another text in the draft. BEND_RULES.md says: b'])
  expect(of(one, two, { ...one, line: 3 })).toEqual(['The draft has a line 3, but BEND_RULES.md has none with that number.'])
  expect(of(one, two, { text: 'c' })).toEqual([expect.stringContaining('An entry has no line number or no text')])
  for (const rules of [[], undefined]) expect(of(one, { ...two, rules, note: ' ' })).toEqual(['Line 2 has no rule and no note. Say in the note why.'])
  expect(of(one, { ...two, rules: 'NoForcePush', note: 'x' })[0]).toBe('Line 2: "rules" is not a list.')
})

test('each fault of a rule is told in words, with its line', () => {
  const fault = (rule: unknown) => faultsOf(draft([{ line: 7, text: 'a', rules: [rule] }]), '7. a').join('\n')
  const cases: [unknown, string][] = [
    ...['NoChange', 'NoEdit', 'NoReadOrChange', 'TreeDeleteOnlyUnder'].map((kind): [unknown, string] => [{ kind }, 'a path is missing']),
    [{ kind: 'NoChange', path: ' ' }, 'a path is missing'],
    [{ kind: 'NoChange', path: 'docs\\api' }, 'has a backslash'],
    [{ kind: 'NoChange', path: '/etc' }, 'does not start in the project folder'],
    [{ kind: 'NoChange', path: 'C:/Users/ann/app/specs' }, 'does not start in the project folder'],
    [{ kind: 'NoChange', path: '~/notes' }, 'does not start in the project folder'],
    [{ kind: 'NoChange', path: '*.pem' }, 'has a wildcard'],
    [{ kind: 'NoChange', path: 'a?' }, 'has a wildcard'],
    [{ kind: 'NoChange', path: 'docs/../specs' }, 'has ".." in it'],
    [{ kind: 'NoChange', path: './' }, 'is the whole project'],
    [{ kind: 'NoChange', path: 'a\nb' }, 'a line break'],
    [{ kind: 'NoPushTo' }, 'the name of one branch'],
    [{ kind: 'NoPushTo', branch: 'release/*' }, 'the name of one branch'],
    [{ kind: 'NoPushTo', branch: 'refs/heads/main' }, 'the name of one branch'],
    [{ kind: 'Remind', command: '' }, 'one command on one row'],
    [{ kind: 'Remind', command: 'a\nb' }, 'one command on one row'],
    [{ kind: 'TrustScript', name: 'lint' }, 'there is no kind of rule "TrustScript"'],
    ['NoChange', 'there is no kind of rule'],
  ]
  for (const [rule, words] of cases) expect([rule, fault(rule)]).toEqual([rule, expect.stringContaining(words)])
  for (const [rule] of cases) expect(fault(rule)).toMatch(/^Line 7: /)
  for (const path of ['app/[id]/page.tsx', 'a..b/c', 'Größe & Maß/ü', '.env']) expect([path, fault({ kind: 'NoChange', path })]).toEqual([path, ''])
  for (const branch of ['main', 'release/1.2', 'größe']) expect([branch, fault({ kind: 'NoPushTo', branch })]).toEqual([branch, ''])
})

test('a project has one folder for deleting trees', () => {
  const tree = (line: number, text: string, path: string) => ({ line, text, rules: [{ kind: 'TreeDeleteOnlyUnder', path }] })
  expect(faultsOf(draft([tree(1, 'a', 'tmp'), tree(2, 'b', 'out')]), '1. a\n2. b')).toEqual([expect.stringContaining('more than once (line 1, line 2)')])
})

// ----------------------------------------------------------- in plain words

const kindOf = (path: string) => (path.endsWith('.env') ? 'file' : path === 'gone' ? undefined : 'dir') as 'file' | 'dir' | undefined

test('every kind of rule is one plain sentence or two', () => {
  const cases: [Rule, string][] = [
    [{ kind: 'NoChange', path: 'specs' }, 'specs/ stays as it is. An edit is refused, and what a program changes there is put back.'],
    [{ kind: 'NoEdit', path: 'build' }, 'build/ is not edited by hand. An edit is refused; a program, such as a build, may write there, and it may be deleted.'],
    [{ kind: 'NoReadOrChange', path: 'config/.env' }, 'config/.env is not read and stays as it is. Reading and editing it are refused, what a program changes there is put back, and its content is blanked in what Claude sees.'],
    [{ kind: 'TreeDeleteOnlyUnder', path: 'v1.2/tmp' }, 'A command in the project that deletes a folder with everything in it is refused, unless the folder is under v1.2/tmp/.'],
    [{ kind: 'NoForcePush' }, 'A git push that replaces what is on the server is refused: a forced push, a moved tag.'],
    [{ kind: 'NoPushTo', branch: 'main' }, 'A git push to the branch main is refused.'],
    [{ kind: 'AskInstall' }, 'You are asked before a package is installed.'],
    [{ kind: 'AskNewFolder' }, 'You are asked before a new folder is made at the top of the project.'],
    [{ kind: 'Remind', command: 'npm test' }, 'When files changed and "npm test" did not run after that, Claude is reminded before it ends its turn.'],
  ]
  for (const [rule, words] of cases) expect(say(rule, kindOf)).toBe(words)
})

test('the user sees every line, and a line that forbids something without a rule is marked', () => {
  const shown = show('C:/Users/ann/app', LINES, kindOf)
  expect(shown).toContain('Rules for C:/Users/ann/app\n\n1. Never delete or edit files in `specs/`.\n   specs/ stays as it is.')
  expect(shown).toContain("aren't otherwise changing.\n   Not enforced, left to Claude. A matter of judgment.")
  expect(shown).toContain('12. Never commit a `*.pem` file.\n   CHECK THIS: the line forbids something, but bend-guard does not enforce it. bend-guard has no rule for a wildcard.')
  const isMarked = (text: string) => show('x', [{ line: 1, text, rules: [], note: 'n' }], kindOf).includes('CHECK THIS')
  for (const text of ['Never touch docs/api', 'Do not change package.json', 'Nobody edits .npmrc', 'Don\u2019t run npm publish', 'You must not `curl`']) expect([text, isMarked(text)]).toEqual([text, true])
  for (const text of ['Never be rude', 'Prefer `const`', "Don't add comments, e.g. for a loop"]) expect([text, isMarked(text)]).toEqual([text, false])
  expect(show('x', [{ line: 1, text: 'a', rules: [{ kind: 'NoForcePush' }], note: 'Only half of it.' }], kindOf)).toContain('a moved tag.\n   Note: Only half of it.')
  // A name that is not there can be a slip. A build has not to be there yet.
  const looks = (kind: 'NoChange' | 'NoReadOrChange' | 'NoEdit') => show('x', [{ line: 1, text: 'a', rules: [{ kind, path: 'gone' }] }], kindOf).includes('LOOK: there is no gone in the project now.')
  expect([looks('NoChange'), looks('NoReadOrChange'), looks('NoEdit')]).toEqual([true, true, false])
})

// ---------------------------------------------------------- for other parts

test('the checker gets its kinds, the watch gets the places that are put back', () => {
  expect(bendRules(LINES)).toEqual([
    { $: 'NoChange', rel: 'specs' },
    { $: 'NoReadOrChange', rel: '.env' },
    { $: 'NoReadOrChange', rel: 'secrets' },
    { $: 'NoEdit', rel: 'build' },
    { $: 'NoEdit', rel: 'dist' },
    { $: 'NoForcePush' },
    { $: 'NoPushTo', branch: 'main' },
    { $: 'TreeDeleteOnlyUnder', rel: 'tmp' },
  ])
  expect(zones(LINES)).toEqual([
    { path: 'specs', line: 1, isSecret: false },
    { path: '.env', line: 2, isSecret: true },
    { path: 'secrets', line: 2, isSecret: true },
  ])
})

// ------------------------------------------------------------ the approvals

const project = (root: string, more: Partial<Project> = {}): Project => ({ root, lines: LINES, rulesHash: 'ab12', mode: 'on', approvedAt: '2030-01-01T00:00:00Z', ...more })
const roots = (projects: readonly Project[]) => projects.map(p => p.root)

test('which folders are in a project', () => {
  const inside = [['C:/Users/ann/My App', 'C:\\Users\\Ann\\my app\\src'], ['C:/Users/ann/My App', 'c:/users/ann/my app'], ['//server/share/x', '\\\\SERVER\\share\\x\\y'], ['/home/ann/app', '/home/ann/app/sub/'], ['/', '/srv'], ['C:/', 'C:\\x']]
  const outside = [['C:/Users/ann/My App', 'C:/Users/ann/My Apples'], ['C:/Users/ann', 'C:/Users'], ['/home/ann/app/sub', '/home/ann/app/subway/'], ['/home/ann/app', '/home/ann/App'], ['C:/', 'D:/x']]
  for (const [root, folder] of inside) expect([root, folder, holds(root!, folder!)]).toEqual([root, folder, true])
  for (const [root, folder] of outside) expect([root, folder, holds(root!, folder!)]).toEqual([root, folder, false])
})

test('no two projects share a folder name', () => {
  expect(slugOf('C:/Users/ann/My App')).toBe('c+users+ann+my app')
  expect(slugOf('c:\\users\\ANN\\my app\\')).toBe('c+users+ann+my app')
  expect(slugOf('/home/ann/app')).toBe('+home+ann+app')
  const all = ['/', '/a/b', '/a+b', '/a%2bb', '/A/b', '/a-b', '/a b', '/c/a', 'C:/a', '//c/a'].map(slugOf)
  expect(new Set(all).size).toBe(all.length)
  for (const slug of all) expect(slug).toMatch(/^[^/\\:]+$/)
  for (const root of ['/a/b', '/a+b', '/a%2bb', '/a%25b', '/A b/c', 'c:/users/ann/my app', '//server/share/x', 'd:/100%/a+b']) expect(rootOf(slugOf(root))).toBe(root)
})

test('approvals that are missing, damaged or of another version are told apart', () => {
  expect(readApproved(undefined)).toEqual({ projects: [] })
  for (const text of ['', '{"version": 3,', 'null', '[]', '{"version":2,"projects":{}}', '{"version":3}']) expect([text, readApproved(text).projects, readApproved(text).fault]).toEqual([text, [], expect.stringContaining('/bend-guard:rules')])
  const { root, ...good } = project('/a')
  const read = (projects: object) => readApproved(JSON.stringify({ version: 3, seal: fingerprint(JSON.stringify(projects)), projects }))
  expect(read({ '/a': good })).toEqual({ projects: [project('/a')] })
  for (const bad of [null, {}, { ...good, mode: 'maybe' }, { ...good, lines: [{ line: 1, text: 'a', rules: [{ kind: 'NoChange', path: '../x' }] }] }]) {
    const r = read({ '/a': good, '/b': bad })
    expect([roots(r.projects), r.fault]).toEqual([['/a'], expect.stringContaining('damaged for /b,')])
  }
})

test('approvals that something else than bend-guard has written do not count', () => {
  const text = approvedText([project('/a')])
  expect(readApproved(text)).toEqual({ projects: [project('/a')] })
  expect(readApproved(text.replace(/\n/g, '\r\n'))).toEqual({ projects: [project('/a')] })
  for (const other of [text.replace('"mode": "on"', '"mode": "off"'), text.replace('"path": "specs"', '"path": "x"'), text.replace(/"seal": "[^"]+",/, ''), '{"version":3,"projects":{}}']) expect([other === text, readApproved(other)]).toEqual([false, { projects: [], fault: expect.stringMatching(/something else than bend-guard/) }])
})

const DIR = 'C:/Users/ann/.claude/bend-guard'
const FILE = `${DIR}/approved.json`

test('an approval is stored, replaced and forgotten, whatever the capitals on Windows', async () => {
  const m = memory()
  await approve(m, DIR, project('C:/Users/ann/app'))
  await approve(m, DIR, project('/home/ann/app'))
  expect(JSON.parse(m.get(FILE)!).version).toBe(3)
  expect(readApproved(m.get(FILE))).toEqual({ projects: [project('C:/Users/ann/app'), project('/home/ann/app')] })
  await approve(m, DIR, project('c:/users/ann/App', { mode: 'off' }))
  expect(readApproved(m.get(FILE)).projects).toEqual([project('/home/ann/app'), project('c:/users/ann/App', { mode: 'off' })])
  await forget(m, DIR, 'C:/Users/ann/app')
  await forget(m, DIR, '/home/ann/APP')
  expect(roots(readApproved(m.get(FILE)).projects)).toEqual(['/home/ann/app'])
})

test('two sessions that approve at once both count, also for the first approval', async () => {
  for (const files of [{}, { [FILE]: approvedText([]) }] as Record<string, string>[]) {
    const m = memory(files)
    await Promise.all(['/a', '/b', '/c'].map(root => approve(m, DIR, project(root))))
    expect(roots(readApproved(m.get(FILE)).projects).sort()).toEqual(['/a', '/b', '/c'])
  }
  const m = memory()
  await approve(m, DIR, project('/a'))
  const read = m.read
  m.read = async path => {
    const text = await read(path)
    m.read = read
    await forget(m, DIR, '/a')
    return text
  }
  await approve(m, DIR, project('/b'))
  expect(roots(readApproved(m.get(FILE)).projects)).toEqual(['/b'])
})

test('a file that cannot be read is left alone, a damaged one is kept beside the new one', async () => {
  const m = memory()
  await approve(m, DIR, project('/a'))
  const before = m.get(FILE)
  m.secret.add(FILE)
  await expect(approve(m, DIR, project('/b'))).rejects.toThrow('cannot be read')
  expect(m.get(FILE)).toBe(before)
  const old = memory({ [FILE]: '{"version":2,"projects":{"/z":{}}}' })
  await approve(old, DIR, project('/b'))
  expect(roots(readApproved(old.get(FILE)).projects)).toEqual(['/b'])
  expect(old.get(`${DIR}/approved.before.json`)).toBe('{"version":2,"projects":{"/z":{}}}')
  const lost: Disk = { ...memory(), write: async () => false }
  await expect(approve(lost, DIR, project('/b'))).rejects.toThrow('another session')
})
