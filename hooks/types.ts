// bend-guard: the types that the parts share, and the values that go to the
// compiled checker (hooks/policy.mjs) and come back.

// ---------------------------------------------------------------- the rules

// One rule, as data. `path` is relative to the project, with forward slashes.
export type Rule =
  // nobody changes it: a call that does is refused, and what a program changes is put back
  | { kind: 'NoChange'; path: string }
  // not by hand: a call that writes there is refused. A program may (build output), and
  // what a program makes again may be deleted
  | { kind: 'NoEdit'; path: string }
  // as NoChange, and what stands in it does not reach Claude
  | { kind: 'NoReadOrChange'; path: string }
  // folders are deleted with all they hold only under this one
  | { kind: 'TreeDeleteOnlyUnder'; path: string }
  | { kind: 'NoForcePush' }
  | { kind: 'NoPushTo'; branch: string }
  // the user is asked first
  | { kind: 'AskInstall' }
  | { kind: 'AskNewFolder' }
  // Claude is reminded at the end of a turn in which files changed and this did not run
  | { kind: 'Remind'; command: string }

// One numbered line of BEND_RULES.md and what it became. A line without rules is
// for Claude's judgment; `note` says why.
export type Line = { line: number; text: string; rules: Rule[]; note?: string }

// `root`: absolute, forward slashes, as the disk spells it.
export type Project = { root: string; lines: Line[]; rulesHash: string; mode: 'on' | 'off'; approvedAt: string }

// ----------------------------------------------------------------- the disk

export type Entry = { name: string; kind: 'file' | 'dir' | 'other'; size: number; mtimeMs: number; isLink: boolean }

// Claude Code reads at most 4 MiB of a file at once.
export const PART = 3 << 20

// What the parts need from the disk; register.tsx builds it from $.fs. The first five
// never throw: what cannot be read is undefined. The others throw when they fail.
export type Disk = {
  read: (path: string) => Promise<string | undefined>
  bytes: (path: string, from?: number) => Promise<string | undefined> // in base64, PART bytes at most
  list: (folder: string) => Promise<readonly Entry[] | undefined>
  stat: (path: string) => Promise<(Omit<Entry, 'name'> & { version?: number }) | undefined>
  real: (path: string) => Promise<string | undefined> // with every link followed
  // `ifVersion` 0: only when it does not exist. False: somebody else was first.
  write: (path: string, text: string, ifVersion?: number) => Promise<boolean>
  copy: (from: string, to: string) => Promise<void> // keeps the time of change
  // A folder with all that it holds, by a program of the system. That is many times faster,
  // and some of it can be missing afterwards.
  clone: (from: string, to: string) => Promise<void>
  // Removes a folder with all that it holds, by a program of the system. Links in it go,
  // and not what they lead to. Some of it can be there still afterwards.
  clear: (folder: string) => Promise<void>
  // Some files of a folder into another folder, with their times, by programs of the
  // system. What such a program could not do has not been done. 'move' does each file in one
  // step, over what stands there; 'take' is for where nothing stands yet. For more than
  // `few` files of one folder this is faster than one by one.
  inBulk: (how: 'copy' | 'move' | 'take', folders: readonly { from: string; to: string; names: readonly string[] }[]) => Promise<void>
  few: number
  move: (from: string, to: string) => Promise<void> // over a file, and never through a link
  remove: (path: string) => Promise<void> // a file, a link or an empty folder
  // What stands in these links, by path, and how to make one. Not on Windows.
  linksIn: (paths: readonly string[]) => Promise<Map<string, string>>
  makeLink: (text: string, path: string) => Promise<void>
  // The rights of these files and folders, by path, and how to give them. None on Windows.
  // What bend-guard makes is its user's alone at first.
  modes: (paths: readonly string[]) => Promise<Map<string, string>>
  chmod: (modes: ReadonlyMap<string, string>) => Promise<void>
}

// A folder with all that is in it.
export async function removeAll(disk: Disk, path: string): Promise<void> {
  const all = async (folder: string): Promise<string[]> => [...(await Promise.all(((await disk.list(folder)) ?? []).map(e => (e.kind === 'dir' && !e.isLink ? all(`${folder}/${e.name}`) : [`${folder}/${e.name}`])))).flat(), folder]
  let files = await all(path)
  if (files.length > 5 * disk.few) {
    await disk.clear(path).catch(() => undefined)
    if (!(await disk.stat(path))) return
    files = await all(path)
  }
  for (const file of files) await disk.remove(file)
}

// ------------------------------------------------------- values of the checker
//
// Bend's lists are Con and Nil, Bool is a boolean, String a string, and every
// other value is { $: '<Constructor>', ...fields }.

export type BendList<T> = { $: 'Con'; head: T; tail: BendList<T> } | { $: 'Nil' }
export type BendMaybe<T> = { $: 'Some'; value: T } | { $: 'None' }

export type BendRule =
  | { $: 'NoChange' | 'NoEdit' | 'NoReadOrChange' | 'TreeDeleteOnlyUnder'; rel: string }
  | { $: 'NoForcePush' }
  | { $: 'NoPushTo'; branch: string }

// `cwds`: the folders that the shell can be in, the likeliest first. `state`:
// bend-guard's own folder. Paths as the system spells them, or with forward slashes.
export type BendCall = {
  $: 'Call'
  tool: string
  args: BendList<{ $: 'Arg'; key: string; value: string }>
  cwds: BendList<string>
  root: string
  home: string
  state: string
  rules: BendList<BendRule>
}

export type BendVerdict = { $: 'Allow' } | { $: 'Deny'; reason: string }

export type BendAction = { $: string; path: { segs: BendList<string> } } // what is used of it
export type BendMeaning = { $: 'Known'; actions: BendList<BendAction> } | { $: 'Unknown'; why: string; known: BendList<BendAction> }

// What to do with one path after a call, in this order.
export type BendStep =
  | { $: 'Keep' } // keep the version that stands there now
  | { $: 'PutBack'; stamp: string } // write the approved version there
  | { $: 'TakeAway' } // remove what stands there

export type Checker = {
  // the answer for a call; refused only when a rule or bend-guard's own files are hit
  'Policy.decide': (call: BendCall) => BendVerdict
  // what the call does, as far as it can be read
  'Policy.meaning': (call: BendCall) => BendMeaning
  // for one path: the approved version, the one before the call, the one after it
  'Repair.steps': (approved: BendMaybe<string>, before: BendMaybe<string>, now: BendMaybe<string>) => BendList<BendStep>
}
