// Calls the compiled checker the way the plugin does, for a made-up project.
//
//   const P = await load()                 // BG_POLICY, or hooks/policy.mjs
//   P['Policy.decide'](call('Bash', { command: 'rm -rf specs' })).$   // 'Deny'

import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { bendCall, bendList } from '../../hooks/call.ts'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const POLICY = path.resolve(process.env.BG_POLICY ?? path.join(HERE, '..', '..', 'hooks', 'policy.mjs'))

export const ROOT = 'C:/Users/ann/app'
export const HOME = 'C:/Users/ann'
export const RULES = [
  { kind: 'NoChange', path: 'specs' },
  { kind: 'NoReadOrChange', path: '.env' },
  { kind: 'NoReadOrChange', path: 'secrets' },
  { kind: 'NoEdit', path: 'build' },
  { kind: 'NoEdit', path: 'dist' },
  { kind: 'NoForcePush' },
  { kind: 'NoPushTo', branch: 'main' },
  { kind: 'TreeDeleteOnlyUnder', path: 'tmp' },
]

export const load = async (file = POLICY) => (await import(pathToFileURL(file).href)).default

export function fromList(l) {
  const out = []
  for (; l.$ === 'Con'; l = l.tail) out.push(l.head)
  return out
}

const bendRule = ({ kind, path: rel, branch }) => ({ $: kind, ...(rel !== undefined && { rel }), ...(branch !== undefined && { branch }) })

// opts: root, home, state, rules (as in types.ts), cwds (the folders that the shell
// can be in; none: not known).
export function call(tool, args, { root = ROOT, home = HOME, state = `${home}/.claude/bend-guard`, rules = RULES, cwds = [root] } = {}) {
  const c = bendCall(tool, args, { root, home, state, cwd: '', rules: bendList(rules.map(bendRule)) })
  return { ...c, cwds: bendList(cwds) }
}

const showPath = p => `${p.drive}:/${fromList(p.segs).join('/')}`
const showField = ([k, v]) => (v?.$ === 'Path' ? showPath(v) : v?.$ === 'Con' || v?.$ === 'Nil' ? `[${fromList(v).join(',')}]` : `${k}=${v}`)
const showAction = ({ $, ...fields }) => [$, ...Object.entries(fields).map(showField)].join(' ')
const showActions = l => `[${fromList(l).map(showAction).join(', ')}]`

// 'Known[DeleteTree c:/x, Read c:/y]' or 'Unknown(why)[...]'
export const showMeaning = m => (m.$ === 'Known' ? `Known${showActions(m.actions)}` : `Unknown(${m.why})${showActions(m.known)}`)
