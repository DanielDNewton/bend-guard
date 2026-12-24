// What stands beneath the plugin in a test: a disk in memory, a clock, the user's
// answers, and tools that do what the test says.
import { mock } from 'claude-code/testing'

import { approvedText } from '../../hooks/rules.ts'
import type { Line, Project } from '../../hooks/types.ts'
import { type Memory, memory } from './disk.ts'

// With the paths of the system that the tests run on: elsewhere C:/ is no full path.
export const isWindows = !String((import.meta as any).dir).startsWith('/')
export const HOME = isWindows ? 'C:/Users/ann' : '/home/ann'
export const native = (path: string): string => (isWindows ? path.replace(/\//g, '\\') : path)
export const ROOT = `${HOME}/My app`
export const OWN = `${HOME}/.claude/bend-guard`
export const KEY = 'zq8Kx7Lw2Pf9Rt4Vn6Bm3Hd5Js'
export const RULES = '1. Never change `specs/`.\n2. Never read `.env`.\n3. Never edit `build/` by hand.\n4. Be kind.\n'
export const LINES: Line[] = [
  { line: 1, text: 'Never change `specs/`.', rules: [{ kind: 'NoChange', path: 'specs' }] },
  { line: 2, text: 'Never read `.env`.', rules: [{ kind: 'NoReadOrChange', path: '.env' }] },
  { line: 3, text: 'Never edit `build/` by hand.', rules: [{ kind: 'NoEdit', path: 'build' }] },
  { line: 4, text: 'Be kind.', rules: [], note: 'A matter of judgment.' },
]
export const projectOf = (lines: Line[] = LINES, more: Partial<Project> = {}): Project => ({ root: ROOT, lines, rulesHash: '', mode: 'on', approvedAt: '2030-01-01T00:00:00Z', ...more })

export type World = {
  disk: Memory
  clock: any
  said: string[] // to the user
  asked: string[]
  ran: any[] // calls that reached the tool
  env: Record<string, string | undefined>
  // What the next calls do, and what they answer.
  tool: (e: any) => any
  answer: string | undefined // of the user to a question; undefined: nobody can be asked
  cwd: string
  below: { decision: string; reason?: string } // what Claude Code itself says to a call
  git: (args: readonly string[], stdin?: string) => string | undefined // undefined: it fails
}

export function world(on: any, { approved = [projectOf()], files = {}, root = ROOT }: { approved?: readonly Project[]; files?: Record<string, string>; root?: string } = {}): World {
  const plugin = String((import.meta as any).dir).replace(/\\/g, '/').replace(/\/tests\/lib\/?$/, '')
  const disk = memory({ [`${plugin}/git-hooks/push.sh`]: 'push', [`${plugin}/git-hooks/hand-on.sh`]: 'hand on', [`${ROOT}/BEND_RULES.md`]: RULES, [`${ROOT}/specs/a.md`]: 'the truth', [`${ROOT}/.env`]: `KEY=${KEY}\nPORT=3000\n`, [`${ROOT}/build/out.js`]: 'x', [`${ROOT}/src/x.js`]: 'x', ...(approved.length > 0 ? { [`${OWN}/approved.json`]: approvedText(approved) } : {}), ...files })
  const w: World = { disk, clock: mock.clock(on, { now: disk.at.now }), said: [], asked: [], ran: [], env: { [isWindows ? 'USERPROFILE' : 'HOME']: native(HOME) }, tool: () => ({}), answer: undefined, cwd: root, below: { decision: 'allow' }, git: () => undefined }
  const value = (f: (e: any) => any) => async (_: any, e: any) => {
    try {
      return { value: await f(e) }
    } catch (x) {
      return { deny: String((x as Error).message) }
    }
  }
  const missing = (path: string) => {
    throw new Error(`ENOENT: ${path}`)
  }
  const slashed = (p: string) => p.replace(/\\/g, '/')
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.end', (_: any, e: any) => ({ sessionId: e.sessionId }))
  on('session.info', value(() => ({ platform: isWindows ? 'windows' : 'linux' })))
  on('session.id', value(() => 'one-session'))
  on('session.root', value(() => native(root)))
  on('session.cwd', value(() => native(w.cwd)))
  on('env.get', value(e => w.env[e.name]))
  on('env.set', value(e => void (w.env[e.name] = e.value)))
  on('command.register', value(e => ({ command: e.name })))
  on('ui.log', value(e => void w.said.push(String(e.text))))
  on('fs.read', value(async e => {
    const p = slashed(e.path)
    if (e.as === 'bytes') return { base64: (await disk.bytes(p, e.offset)) ?? missing(p) }
    return (await disk.read(p)) ?? missing(p)
  }))
  on('fs.list', value(async e => (await disk.list(slashed(e.path))) ?? missing(e.path)))
  on('fs.stat', value(async e => {
    const s = (await disk.stat(slashed(e.path))) ?? missing(e.path)
    return e.resolve ? { ...s, realPath: await disk.real(slashed(e.path)) } : s
  }))
  on('fs.write', value(async e => {
    const isSet = await disk.write(slashed(e.path), String(e.text ?? e.data), e.ifVersion)
    return e.ifVersion === undefined ? undefined : { isSet, version: (await disk.stat(slashed(e.path)))?.version ?? 0 }
  }))
  on('fs.copy', value(e => disk.copy(slashed(e.from), slashed(e.to))))
  on('fs.rename', value(e => disk.move(slashed(e.from), slashed(e.to))))
  on('fs.remove', value(e => disk.remove(slashed(e.path))))
  on('process.run', value(e => {
    const stdout = e.argv[0] === 'git' ? w.git(e.argv.slice(1), e.init?.stdin) : undefined
    return { exitCode: stdout === undefined ? 1 : 0, stdout: stdout ?? '', stderr: '', isStdoutTruncated: false }
  }))
  on('tool.check', () => w.below)
  on('tool.call', async (_: any, e: any) => {
    if (e.tool === 'AskUserQuestion') {
      const { question } = e.questions[0]
      w.asked.push(question)
      return w.answer === undefined ? { deny: 'nobody can be asked' } : { result: { questions: e.questions, answers: { [question]: w.answer } } }
    }
    w.ran.push(e)
    disk.at.now += 1000
    const r = (await w.tool(e)) ?? {}
    disk.at.now += 1000
    return { result: { stdout: r.text ?? '', stderr: '', interrupted: false, ...r.result }, text: r.text ?? '', ...(r.isError ? { isError: true } : {}) }
  })
  on('classic.Stop', () => ({}))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text, context: e.context }))
  return w
}
