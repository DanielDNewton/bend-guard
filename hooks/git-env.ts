// The environment for the commands that Claude starts, with which git itself
// checks each push: git-hooks/push.sh.

import type { Disk, Rule } from './types.ts'

// The names that git gives to hooks, without those of a repository that receives a
// push: it does not get this setting. Three more are left out, so a repository's own
// hooks of these names do not run while a push rule is in force on git before 2.54:
// - push-to-checkout: git updates the work tree itself only when it is missing.
// - reference-transaction and post-index-change: git starts them several times for
//   each commit, and on Windows each start takes about as long as a commit.
const HOOKS =
  'applypatch-msg pre-applypatch post-applypatch pre-commit pre-merge-commit prepare-commit-msg commit-msg post-commit pre-rebase post-checkout post-merge pre-push post-rewrite pre-auto-gc sendemail-validate p4-changelist p4-prepare-changelist p4-post-changelist p4-pre-submit'.split(' ')

// It stands before and after bend-guard's settings, so that they can be cut out again.
const MARK = "'bend-guard.hook=1'"

const quoted = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`

// Whether git can take a hook from its settings, beside those of the repository.
export function hasHookSettings(version: string): boolean {
  const [, major, minor] = /(\d+)\.(\d+)/.exec(version) ?? []
  return Number(major) > 2 || (Number(major) === 2 && Number(minor) >= 54)
}

// The variables to set; none without a rule about pushes. `version`: what git --version
// prints. `hooks`: the folder that keepHooks fills.
export function gitEnv(env: { GIT_CONFIG_PARAMETERS?: string }, hooks: string, root: string, rules: readonly Rule[], version: string): Record<string, string> {
  const branches = rules.flatMap(rule => (rule.kind === 'NoPushTo' ? [rule.branch] : []))
  const noForce = rules.some(rule => rule.kind === 'NoForcePush')
  if (branches.length === 0 && !noForce) return {}
  // git gives the command to its shell.
  const ours = hasHookSettings(version) ? ['hook.bend-guard.enabled=true', 'hook.bend-guard.event=pre-push', `hook.bend-guard.command=. ${quoted(`${hooks}/push.sh`)}`] : [`core.hooksPath=${hooks}`]
  // A session that a command of another session started has bend-guard's settings already.
  const others = (env.GIT_CONFIG_PARAMETERS ?? '').split(MARK).filter((_, n) => n % 2 === 0)
  return {
    // Of all the places for settings, git reads this one last. git -c adds to it.
    GIT_CONFIG_PARAMETERS: [...others.map(text => text.trim()).filter(Boolean), MARK, ...ours.map(quoted), MARK].join(' '),
    BEND_GUARD_NO_PUSH: branches.join('\n'),
    BEND_GUARD_NO_FORCE: noForce ? '1' : '',
    BEND_GUARD_ROOT: root,
  }
}

// Fills the folder that git takes its hooks from, or makes it again what it was: before
// 2.54, a program that installs hooks writes there. True: something had changed it.
export async function keepHooks(disk: Disk, plugin: string, hooks: string, version: string): Promise<boolean> {
  const source = (name: string): string => `${plugin}/git-hooks/${name === 'push.sh' ? name : 'hand-on.sh'}`
  const [push, handOn, there] = await Promise.all([disk.stat(source('push.sh')), disk.stat(source('')), disk.list(hooks)])
  if (!push || !handOn) return false // the plugin was updated or removed; what is there still works
  const missing = new Set(['push.sh', ...(hasHookSettings(version) ? [] : HOOKS)])
  let isChanged = false
  for (const e of there ?? []) {
    const as = e.name === 'push.sh' ? push : handOn
    if (missing.has(e.name) && !e.isLink && e.size === as.size && Math.abs(e.mtimeMs - as.mtimeMs) <= 1) missing.delete(e.name)
    else if (e.kind !== 'dir' || e.isLink) {
      // Not written over: a copy to a link goes where the link leads.
      await disk.remove(`${hooks}/${e.name}`)
      isChanged = true
    }
  }
  await Promise.all([...missing].map(name => disk.copy(source(name), `${hooks}/${name}`)))
  return isChanged || (there !== undefined && missing.size > 0)
}
