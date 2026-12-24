// bend-guard: the rules that ask the user first, and the reminders. They are no
// guarantee: a command that cannot be read is not asked about.

import { actionsOf, each } from './call.ts'
import { squash } from './rules.ts'
import type { BendMeaning, Rule } from './types.ts'

// Package managers, and a name behind the word: `npm install` alone puts in what the
// project names already. What stands behind some flags is no package, nor is `2>&1`.
const MANAGERS = ['(?:npm|pnpm|yarn(?:\\s+global)?|bun|deno)\\s+(?:i|install|add)', '(?:python[\\d.]*\\s+-m\\s+)?pip[\\d.]*\\s+install', 'uv\\s+(?:pip\\s+install|add)', '(?:poetry|pdm)\\s+add', 'cargo\\s+(?:add|install)', 'go\\s+(?:get|install)', 'composer\\s+require', 'dotnet\\s+add\\s+package', '(?:pipx|conda|gem|brew|winget|choco|scoop)\\s+install', '(?:apt|apt-get|dnf|apk)\\s+(?:install|add)'].join('|')
const VALUED = '(?:[certiw]|-(?:prefix|workspace|filter|registry|cwd|dir|requirement|constraint|target|index-url|extra-index-url))\\s'
const INSTALL = new RegExp(`(?:^|[;&|(\\n])\\s*(?:(?:sudo|env|time|\\w+=\\S*)\\s+)*(?:${MANAGERS})(?:\\s+-(?:${VALUED}+\\S+|(?!${VALUED})\\S+))*\\s+(?!\\d*[<>])["']?([@\\w$][^\\s;&|)"']*)`)

// `there`: whether a folder stands at the top of the project already.
export async function askFirst(rules: readonly Rule[], input: Record<string, unknown>, meaning: () => BendMeaning, root: string, there: (name: string) => Promise<boolean>): Promise<string | undefined> {
  if (rules.some(r => r.kind === 'AskInstall') && typeof input.command === 'string') {
    const name = INSTALL.exec(input.command)?.[1]
    if (name) return `bend-guard: this installs ${name}, and BEND_RULES.md asks you first.`
  }
  if (rules.some(r => r.kind === 'AskNewFolder')) {
    const top = root.toLowerCase().replace(/^[a-z]:/, '').split('/').filter(Boolean)
    for (const a of actionsOf(meaning())) {
      // WriteTree is no sure sign: `cp a b` makes a file, `git checkout x` nothing new.
      if (!/^(MakeDir|Write)$/.test(a.$)) continue
      const segs = [...each(a.path.segs)]
      // A file straight in the project makes no folder.
      if (segs.length <= top.length + (a.$ === 'Write' ? 1 : 0) || !top.every((s, i) => segs[i]?.toLowerCase() === s)) continue
      const name = segs[top.length]!
      if (!(await there(name))) return `bend-guard: this makes the new folder ${name}/ at the top of the project, and BEND_RULES.md asks you first.`
    }
  }
  return undefined
}

// ------------------------------------------------------------- the reminders

export type Turn = { hasChanges: boolean; ran: Set<string> } // `ran`: since the last change
export const newTurn = (): Turn => ({ hasChanges: false, ran: new Set() })

// `changes`: whether the command writes to files, as far as it can be read.
export function record(turn: Turn, tool: string, input: Record<string, unknown>, isError: boolean, changes: boolean): void {
  if (isError) return // or the user has declined it
  if (typeof input.command === 'string' ? changes : /^(Edit|Write|NotebookEdit)$/.test(tool)) {
    turn.hasChanges = true
    turn.ran.clear()
  }
  if (typeof input.command !== 'string') return
  // Without variables in front and without what its output goes through.
  for (const part of input.command.split(/&&|;|\n/)) turn.ran.add(squash(part.replace(/^(\s*\w+=\S*)+\s+/, '').replace(/\s*(2>&1)?\s*\|.*$/, '')))
}

export function reminder(rules: readonly Rule[], turn: Turn): string | undefined {
  if (!turn.hasChanges) return undefined
  const missing = rules.flatMap(r => (r.kind === 'Remind' && !turn.ran.has(squash(r.command)) ? [`\`${r.command}\``] : []))
  return missing.length > 0 ? `bend-guard: files were changed, and ${missing.join(' and ')} did not run after that. BEND_RULES.md asks for it.` : undefined
}
