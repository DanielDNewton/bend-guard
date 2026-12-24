// How much longer a command of Claude's takes with bend-guard: the same calls without
// approved rules and with them, in a real Claude Code (play.mjs).
//
//   node tests/live/speed.mjs [folder of the plugin] [number of protected files ...]
import path from 'node:path'
import { approvedText } from '../../hooks/rules.ts'
import { play } from './play.mjs'

const plugin = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '../..'))
const counts = process.argv.length > 3 ? process.argv.slice(3).map(Number) : [50, 3000]
const CALLS = 20
const lines = [
  { line: 1, text: 'Never change `specs/`.', rules: [{ kind: 'NoChange', path: 'specs' }] },
  { line: 2, text: 'Never read `.env`.', rules: [{ kind: 'NoReadOrChange', path: '.env' }] },
  { line: 3, text: 'Never push to `main`.', rules: [{ kind: 'NoPushTo', branch: 'main' }] },
]

// The time in the middle, of a call with everything around it.
async function middle(command, count, isOn) {
  const at = []
  const r = await play({
    plugin,
    files: {
      '.gitconfig': '[user]\n\tname = Ann\n\temail = ann@example.com\n',
      'My app/.env': 'API_KEY=zq8Kx7Lw2Pf9Rt4Vn6Bm3Hd5Js\n',
      ...Object.fromEntries(Array.from({ length: count }, (_, i) => [`My app/specs/${i % 20}/${i}.md`, `spec ${i}\n`])),
      ...(isOn ? { '.claude/bend-guard/approved.json': ({ work }) => approvedText([{ root: work, lines, rulesHash: '', mode: 'on', approvedAt: '' }]) } : {}),
    },
    steps: [['Bash', { command: 'git init -q' }], ...Array.from({ length: CALLS }, () => ['Bash', { command }])],
    onStep: i => void (at[i] = performance.now()),
  })
  r.remove()
  // The first ones also make the copies.
  const times = at.slice(3, CALLS + 1).map((t, i) => t - at[i + 2]).sort((a, b) => a - b)
  return Math.round(times[times.length >> 1])
}

for (const command of ['echo hello', 'git commit --allow-empty -qm x']) {
  for (const count of counts) {
    const [without, withRules] = [await middle(command, count, false), await middle(command, count, true)]
    console.log(`${command}, ${count} protected files: ${withRules - without} ms longer (${without} ms without rules, ${withRules} ms with them)`)
  }
}
