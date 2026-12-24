// bend-guard: a call of Claude's as the compiled checker reads it.

import type { BendAction, BendCall, BendList, BendMeaning, BendRule } from './types.ts'

export const bendList = <T>(items: readonly T[]): BendList<T> => items.reduceRight<BendList<T>>((tail, head) => ({ $: 'Con', head, tail }), { $: 'Nil' })

export function* each<T>(list: BendList<T>): Generator<T> {
  for (let at = list; at.$ === 'Con'; at = at.tail) yield at.head
}
export const actionsOf = (m: BendMeaning): BendAction[] => [...each(m.$ === 'Known' ? m.actions : m.known)]

type Arg = { $: 'Arg'; key: string; value: string }

// A list becomes its key again for each entry. Of an object in a list, each field is one
// argument, <key>.<field>; any other object is its JSON.
const argsOf = (input: object, under = ''): Arg[] =>
  Object.entries(input).flatMap(([name, v]) => {
    const key = under + name
    return (Array.isArray(v) ? v : [v]).flatMap((x): Arg[] => {
      if (x === undefined || x === null) return []
      if (typeof x !== 'object') return [{ $: 'Arg', key, value: String(x) }]
      return Array.isArray(v) && !under ? argsOf(x, `${key}.`) : [{ $: 'Arg', key, value: JSON.stringify(x) }]
    })
  })

export type Around = { root: string; home: string; state: string; cwd: string; rules: BendList<BendRule> }

export function bendCall(tool: string, input: Record<string, unknown>, { cwd, ...around }: Around): BendCall {
  return { $: 'Call', tool, args: bendList(argsOf(input)), cwds: bendList([cwd]), ...around }
}
