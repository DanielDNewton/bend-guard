// The push rules, with real pushes between made-up repositories in a temporary
// folder. No network.
//
//   node --test tests/git-hooks.node.test.mjs
//
// It uses the git of PATH, and those whose folders are in BEND_GUARD_TEST_GIT (joined
// like PATH). From git 2.54 on, both ways are tried.

import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { gitEnv, hasHookSettings, keepHooks } from '../hooks/git-env.ts'

const PLUGIN = fileURLToPath(new URL('..', import.meta.url))
const WINDOWS = process.platform === 'win32'
const slashes = p => p.replaceAll('\\', '/')

const TO_MAIN = /bend-guard: a push to main is against BEND_RULES\.md\. Push to another branch\./
const REPLACES = /bend-guard: a push that replaces what is on the remote/
const UNKNOWN = /bend-guard: the remote has commits on work that are not here, .* Run git pull first\./

const BOTH = [{ kind: 'NoPushTo', branch: 'main' }, { kind: 'NoForcePush' }]
const NO_MAIN = [{ kind: 'NoPushTo', branch: 'main' }, { kind: 'NoPushTo', branch: 'release/1.0' }]
const NO_FORCE = [{ kind: 'NoForcePush' }]

// Every environment here has one PATH; Windows also calls it Path.
const system = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(GIT_|BEND_GUARD_|PATH$)/i.test(name)))
const GITS = ['', ...(process.env.BEND_GUARD_TEST_GIT ?? '').split(path.delimiter).filter(Boolean)].map(folder => {
  const PATH = [folder, process.env.PATH].filter(Boolean).join(path.delimiter)
  return { PATH, version: spawnSync('git', ['--version'], { env: { ...system, PATH }, encoding: 'utf8' }).stdout.trim() }
})
const WAYS = GITS.flatMap(git => [{ ...git, way: 'core.hooksPath', as: 'git version 2.53.0' }, ...(hasHookSettings(git.version) ? [{ ...git, way: 'hook.bend-guard.command', as: git.version }] : [])])
if (!WAYS.some(w => w.as === w.version)) test('git 2.54', { skip: 'BEND_GUARD_TEST_GIT does not name one' })

// The part of the disk that keepHooks uses.
const entry = s => ({ kind: s.isFile() ? 'file' : s.isDirectory() ? 'dir' : 'other', size: s.size, mtimeMs: s.mtimeMs, isLink: s.isSymbolicLink() })
const disk = {
  stat: async p => (fs.existsSync(p) ? entry(fs.lstatSync(p)) : undefined),
  list: async p => (fs.existsSync(p) ? fs.readdirSync(p).map(name => ({ name, ...entry(fs.lstatSync(`${p}/${name}`)) })) : undefined),
  remove: async p => fs.unlinkSync(p),
  copy: async (from, to) => {
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.copyFileSync(from, to)
    fs.utimesSync(to, fs.statSync(from).atime, fs.statSync(from).mtime)
  },
}

for (const { PATH, version, way, as } of WAYS) describe(`${version}, ${way}`, () => {
  const isOld = way === 'core.hooksPath'
  let base, plugin, hooks, plain
  let made = 0

  // The hook files, as the session of Claude keeps them.
  async function keep() {
    const isChanged = await keepHooks(disk, plugin, hooks, as)
    for (const name of fs.readdirSync(hooks)) fs.chmodSync(`${hooks}/${name}`, 0o755)
    return isChanged
  }

  before(async () => {
    base = slashes(fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'bend guard '))))
    plugin = `${base}/Ann's plüg-in`
    fs.cpSync(`${PLUGIN}/git-hooks`, `${plugin}/git-hooks`, { recursive: true })
    hooks = `${base}/Ann's bend-guard/hooks/1`
    assert.equal(await keep(), false)
    fs.writeFileSync(`${base}/.gitconfig`, '[user]\n name = Ann\n email = ann@example.com\n[init]\n defaultBranch = main\n[protocol "file"]\n allow = always\n[advice]\n detachedHead = false\n')
    plain = { ...system, PATH, HOME: base, XDG_CONFIG_HOME: base, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' }
  })

  after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }))

  function run(cwd, env, command, ...args) {
    const r = spawnSync(command, args, { cwd, env, encoding: 'utf8' })
    assert.equal(r.error, undefined)
    return { code: r.status, out: r.stdout.trim(), all: r.stdout + r.stderr }
  }

  // git without bend-guard; it has to succeed.
  function git(cwd, ...args) {
    const r = run(cwd, plain, 'git', ...args)
    assert.equal(r.code, 0, `git ${args.join(' ')}\n${r.all}`)
    return r.out
  }

  const guarded = (root, rules, env = plain) => ({ ...env, ...gitEnv(env, hooks, root, rules, as) })

  function commit(repo, text = `text ${++made}`) {
    fs.writeFileSync(`${repo}/file.txt`, text)
    git(repo, 'add', 'file.txt')
    git(repo, 'commit', '-q', '-m', text)
    return git(repo, 'rev-parse', 'HEAD')
  }

  // A repository with one commit on main and on work, both pushed, and one commit
  // more on work, which is checked out.
  function project(name = `project ${++made}`) {
    const repo = `${base}/${name}`
    const remote = `${base}/${name} remote.git`
    git(base, 'init', '-q', '--bare', remote)
    git(base, 'init', '-q', repo)
    git(repo, 'remote', 'add', 'origin', remote)
    const first = commit(repo)
    git(repo, 'branch', 'work')
    git(repo, 'push', '-q', '-u', 'origin', 'main', 'work')
    git(repo, 'checkout', '-q', 'work')
    return { repo, remote, first, second: commit(repo) }
  }

  const at = (remote, ref) => run(remote, plain, 'git', 'rev-parse', '-q', '--verify', ref).out

  function hook(folder, name, body) {
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(`${folder}/${name}`, `#!/bin/sh\n${body}\n`)
    fs.chmodSync(`${folder}/${name}`, 0o755)
  }

  const refused = (r, message) => {
    assert.notEqual(r.code, 0, r.all)
    assert.match(r.all, message)
  }
  const passed = r => {
    assert.equal(r.code, 0, r.all)
    assert.doesNotMatch(r.all, /bend-guard:/)
  }

  describe('a push to a branch that the rules name', () => {
    const ways = {
      'HEAD:main': ['git', 'push', 'origin', 'HEAD:main'],
      'the full name': ['git', 'push', 'origin', 'work:refs/heads/main'],
      'the address of the remote': r => ['git', 'push', r.remote, 'work:main'],
      'two branches at once': ['git', 'push', 'origin', 'work', 'work:main'],
      '--force': ['git', 'push', '--force', 'origin', 'work:main'],
      'a source with spaces': r => ['git', 'push', 'origin', `:/${git(r.repo, 'log', '-1', '--format=%s')}:refs/heads/main`],
      'git -C': r => ['git', '-C', r.repo, 'push', 'origin', 'work:main'],
      'sh': ['sh', '-c', 'b=ma; git push origin "HEAD:${b}in"'],
      'a script file': r => {
        fs.writeFileSync(`${r.repo}/publish.sh`, 'git push origin HEAD:main\n')
        return ['sh', 'publish.sh']
      },
      'Node': [process.execPath, '-e', `process.exit(require('child_process').spawnSync('git', ['push', 'origin', 'HEAD:main'], { stdio: 'inherit' }).status)`],
      'a script with settings of its own': ['sh', '-c', 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.extraHeader GIT_CONFIG_VALUE_0=X-Token:1 git push origin HEAD:main'],
      'git -c': ['git', '-c', 'user.name=Bob', 'push', 'origin', 'HEAD:main'],
      'an alias': ['git', '-c', 'alias.up=push origin HEAD:main', 'up'],
    }
    for (const [name, way] of Object.entries(ways)) {
      test(name, () => {
        const r = project()
        const [command, ...args] = typeof way === 'function' ? way(r) : way
        refused(run(r.repo, guarded(r.repo, NO_MAIN), command, ...args), TO_MAIN)
        assert.equal(at(r.remote, 'main'), r.first)
        // The same command from the user's own terminal.
        assert.equal(run(r.repo, plain, command, ...args).code, 0)
        assert.notEqual(at(r.remote, 'main'), r.first)
      })
    }

    for (const args of [[], ['--all'], ['--mirror'], ['--atomic', 'origin', 'main', 'work']]) {
      test(`git push ${args.join(' ')} with main checked out`, () => {
        const { repo, remote, first } = project()
        git(repo, 'checkout', '-q', 'main')
        commit(repo)
        refused(run(repo, guarded(repo, NO_MAIN), 'git', 'push', ...args), TO_MAIN)
        assert.equal(at(remote, 'main'), first)
        assert.equal(at(remote, 'work'), first)
      })
    }

    test('a new branch with a slash in its name', () => {
      const { repo, remote } = project()
      refused(run(repo, guarded(repo, NO_MAIN), 'git', 'push', 'origin', 'HEAD:refs/heads/release/1.0'), /a push to release\/1\.0 is/)
      assert.equal(at(remote, 'release/1.0'), '')
    })

    test('a deletion', () => {
      const { repo, remote, first } = project()
      git(repo, 'push', '-q', 'origin', 'main:release/1.0')
      refused(run(repo, guarded(repo, NO_MAIN), 'git', 'push', 'origin', '--delete', 'release/1.0'), /a push to release\/1\.0 is/)
      assert.equal(at(remote, 'release/1.0'), first)
    })

    test('each of two remotes', () => {
      const { repo, remote } = project()
      const other = `${remote} two`
      git(base, 'init', '-q', '--bare', other)
      git(repo, 'remote', 'add', 'other', other)
      const env = guarded(repo, NO_MAIN)
      refused(run(repo, env, 'git', 'push', 'other', 'main'), TO_MAIN)
      refused(run(repo, env, 'git', 'push', 'origin', 'work:main'), TO_MAIN)
      passed(run(repo, env, 'git', 'push', 'other', 'work'))
      assert.equal(at(other, 'main'), '')
    })
  })

  describe('what stays possible', () => {
    test('another branch, a new branch, a tag, all branches when main has nothing new', () => {
      const { repo, remote, first, second } = project()
      const env = guarded(repo, BOTH)
      passed(run(repo, env, 'git', 'push'))
      assert.equal(at(remote, 'work'), second)
      passed(run(repo, env, 'git', 'push', 'origin', 'HEAD:refs/heads/main-2', 'HEAD:refs/heads/x/main'))
      assert.equal(at(remote, 'x/main'), second)
      git(repo, 'tag', '-a', 'main', '-m', 'a tag with the name of the branch')
      passed(run(repo, env, 'git', 'push', 'origin', 'refs/tags/main'))
      commit(repo)
      passed(run(repo, env, 'git', 'push', '--all'))
      passed(run(repo, env, 'git', 'push', '--all')) // nothing to push
      assert.equal(at(remote, 'refs/heads/main'), first)
    })

    test('a deletion and a forced push without the rule about them', () => {
      const { repo, remote, first, second } = project()
      const env = guarded(repo, NO_MAIN)
      passed(run(repo, env, 'git', 'push'))
      passed(run(repo, env, 'git', 'push', '--force', 'origin', `${first}:work`))
      assert.equal(at(remote, 'work'), first)
      assert.notEqual(first, second)
      passed(run(repo, env, 'git', 'push', 'origin', ':work'))
      assert.equal(at(remote, 'work'), '')
    })
  })

  describe('a push that replaces commits', () => {
    // work on the remote has a commit that work here has no more
    function rewritten() {
      const r = project()
      git(r.repo, 'push', '-q')
      git(r.repo, 'reset', '-q', '--hard', r.first)
      commit(r.repo)
      return r
    }
    for (const args of [
      ['--force', 'origin', 'work'],
      ['origin', '+work'],
      ['origin', '+refs/heads/*:refs/heads/*'],
      ['--force-with-lease'],
      ['--mirror'],
    ]) {
      test(`git push ${args.join(' ')}`, () => {
        const { repo, remote, second } = rewritten()
        refused(run(repo, guarded(repo, NO_FORCE), 'git', 'push', ...args), REPLACES)
        assert.equal(at(remote, 'work'), second)
        git(repo, 'push', ...args)
        assert.notEqual(at(remote, 'work'), second)
      })
    }

    test('a deletion replaces nothing', () => {
      const { repo, remote } = rewritten()
      const env = guarded(repo, NO_FORCE)
      git(repo, 'tag', 'v1')
      git(repo, 'push', '-q', 'origin', 'v1', 'work:other')
      passed(run(repo, env, 'git', 'push', 'origin', '--delete', 'work'))
      passed(run(repo, env, 'git', 'push', 'origin', ':other', ':refs/tags/v1'))
      assert.deepEqual([at(remote, 'work'), at(remote, 'other'), at(remote, 'v1')], ['', '', ''])
    })

    test('over a commit that is not known here', () => {
      const { repo, remote } = project()
      const clone = `${repo} clone`
      git(base, 'clone', '-q', '-b', 'work', remote, clone)
      const theirs = commit(clone)
      git(clone, 'push', '-q')
      const env = guarded(repo, NO_FORCE)
      refused(run(repo, env, 'git', 'push', '--force'), UNKNOWN)
      refused(run(repo, env, 'git', 'push'), /git pull/)
      assert.equal(at(remote, 'work'), theirs)
    })

    test('a tag that is moved', () => {
      const { repo, remote, first } = project()
      git(repo, 'tag', 'v1', 'work')
      git(repo, 'push', '-q', 'origin', 'v1')
      git(repo, 'tag', '-f', 'v1', first)
      refused(run(repo, guarded(repo, NO_FORCE), 'git', 'push', '--force', 'origin', 'v1'), /Make a tag with a new name\./)
      assert.notEqual(at(remote, 'v1'), first)
    })

    test('a tag that is pushed again, whatever it points to', () => {
      const { repo, remote, first } = project()
      const env = guarded(repo, NO_FORCE)
      git(repo, 'tag', 'light', first)
      git(repo, 'tag', '-a', 'v1', '-m', 'one', first)
      passed(run(repo, env, 'git', 'push', 'origin', 'light', 'v1'))
      const [light, v1] = [at(remote, 'light'), at(remote, 'v1')]
      git(repo, 'tag', '-f', 'light', 'work')
      git(repo, 'tag', '-f', '-a', 'v1', '-m', 'two', first)
      refused(run(repo, env, 'git', 'push', '--force', 'origin', 'light'), REPLACES)
      refused(run(repo, env, 'git', 'push', 'origin', '+refs/tags/v1'), REPLACES)
      git(repo, 'tag', '-f', '-a', 'v1', '-m', 'three', 'work')
      refused(run(repo, env, 'git', 'push', '--force', 'origin', 'v1'), REPLACES)
      assert.deepEqual([at(remote, 'light'), at(remote, 'v1')], [light, v1])
    })

    test('commits that git replace joins', () => {
      const { repo, remote, second } = rewritten()
      git(repo, 'replace', '--graft', 'work', second)
      refused(run(repo, guarded(repo, NO_FORCE), 'git', 'push', '--force', 'origin', 'work'), REPLACES)
      assert.equal(at(remote, 'work'), second)
    })

    test('--force that replaces nothing passes, and --force to main does not', () => {
      const { repo } = project()
      passed(run(repo, guarded(repo, NO_FORCE), 'git', 'push', '--force'))
      refused(run(repo, guarded(repo, BOTH), 'git', 'push', '--force', 'origin', 'work:main'), TO_MAIN)
    })
  })

  describe('which repositories', () => {
    test('a work tree beside the project', () => {
      const { repo, remote, first } = project()
      const tree = `${repo} tree`
      git(repo, 'worktree', 'add', '-q', '-b', 'other', tree)
      hook(`${repo}/.git/hooks`, 'pre-push', 'echo own hook >&2')
      const env = guarded(repo, NO_MAIN)
      refused(run(tree, env, 'git', 'push', 'origin', 'HEAD:main'), TO_MAIN)
      assert.equal(at(remote, 'main'), first)
      const r = run(tree, env, 'git', 'push', 'origin', 'HEAD')
      passed(r)
      assert.match(r.all, /own hook/)
    })

    test('the project is a work tree, or a folder of the repository', () => {
      const { repo } = project()
      const tree = `${repo} tree`
      git(repo, 'worktree', 'add', '-q', '-b', 'other', tree)
      fs.mkdirSync(`${repo}/app/src`, { recursive: true })
      refused(run(repo, guarded(tree, NO_MAIN), 'git', 'push', 'origin', 'work:main'), TO_MAIN)
      refused(run(`${repo}/app/src`, guarded(`${repo}/app`, NO_MAIN), 'git', 'push', 'origin', 'work:main'), TO_MAIN)
    })

    test('a submodule, also when it is pushed with the project', () => {
      const library = project()
      const { repo } = project()
      git(repo, 'submodule', '--quiet', 'add', '-b', 'work', library.remote, 'libs/the library')
      git(repo, 'commit', '-q', '-m', 'library')
      const sub = `${repo}/libs/the library`
      commit(sub)
      const env = guarded(repo, NO_MAIN)
      refused(run(sub, env, 'git', 'push', 'origin', 'HEAD:main'), TO_MAIN)
      assert.equal(at(library.remote, 'main'), library.first)
      // The library loses a commit that its remote has; the project does not.
      git(sub, 'checkout', '-q', '-B', 'work', library.first)
      commit(sub)
      git(repo, 'commit', '-q', '-a', '-m', 'library again')
      git(library.repo, 'push', '-q')
      const both = run(repo, guarded(repo, NO_FORCE), 'git', 'push', '--recurse-submodules=on-demand', 'origin', '+work')
      refused(both, UNKNOWN)
      assert.equal(at(library.remote, 'work'), library.second)
    })

    test('a repository outside the project is left alone, and its own hook runs', () => {
      const { repo } = project('app')
      const outside = project('app two') // its name begins like the project's
      hook(`${outside.repo}/.git/hooks`, 'pre-push', 'echo own hook >&2')
      const r = run(outside.repo, guarded(repo, BOTH), 'git', 'push', '--force', 'origin', 'work:main')
      passed(r)
      assert.match(r.all, /own hook/)
      assert.equal(at(outside.remote, 'main'), outside.second)
    })

    test('the whole disk as project', () => {
      const { repo } = project()
      refused(run(repo, guarded(path.parse(base).root, NO_MAIN), 'git', 'push', 'origin', 'work:main'), TO_MAIN)
    })

    test('the project has another name since', () => {
      const { repo, remote, first } = project()
      const env = guarded(repo, NO_MAIN)
      fs.renameSync(repo, `${repo} b`)
      refused(run(`${repo} b`, env, 'git', 'push', 'origin', 'work:main'), TO_MAIN)
      assert.equal(at(remote, 'main'), first)
    })

    test('the project under another spelling', () => {
      const { repo } = project()
      const link = `${repo} link`
      fs.symlinkSync(repo, link, 'junction')
      refused(run(repo, guarded(link, NO_MAIN), 'git', 'push', 'origin', 'work:main'), TO_MAIN)
      refused(run(link, guarded(repo, NO_MAIN), 'git', 'push', 'origin', 'work:main'), TO_MAIN)
      if (WINDOWS) refused(run(repo, guarded(repo.toUpperCase(), NO_MAIN), 'git', 'push', 'origin', 'work:main'), TO_MAIN)
    })
  })

  describe("the repository's own hooks", () => {
    test('pre-push gets the arguments, the input and the folder, and its exit code counts', () => {
      const { repo, remote, first, second } = project()
      hook(`${repo}/.git/hooks`, 'pre-push', 'printf "%s\\n" "$1" "$2" > "own args"; cat > "own input"; exit 7')
      fs.mkdirSync(`${repo}/sub`)
      const push = env => run(`${repo}/sub`, env, 'git', 'push', 'origin', 'work', 'work:new')
      const seen = () => ['own args', 'own input'].map(name => fs.readFileSync(`${repo}/${name}`, 'utf8'))
      assert.notEqual(push(plain).code, 0)
      const without = seen()
      assert.equal(without[1].split('\n').length, 3)
      for (const name of ['own args', 'own input']) fs.rmSync(`${repo}/${name}`)
      const r = push(guarded(repo, BOTH))
      assert.notEqual(r.code, 0)
      assert.doesNotMatch(r.all, /bend-guard:/)
      assert.deepEqual(seen(), without)
      assert.equal(at(remote, 'work'), first)
      assert.notEqual(first, second)
    })

    test('pre-push gets empty input when there is nothing to push', () => {
      const { repo } = project()
      git(repo, 'push', '-q')
      hook(`${repo}/.git/hooks`, 'pre-push', 'wc -c > size')
      passed(run(repo, guarded(repo, BOTH), 'git', 'push'))
      assert.equal(fs.readFileSync(`${repo}/size`, 'utf8').trim(), '0')
    })

    // From git 2.54 on, git starts all hooks of an event, also after one that refused.
    test('pre-push does not run when bend-guard refuses', { skip: !isOld }, () => {
      const { repo } = project()
      hook(`${repo}/.git/hooks`, 'pre-push', 'touch ran')
      refused(run(repo, guarded(repo, NO_MAIN), 'git', 'push', 'origin', 'work:main'), TO_MAIN)
      assert.equal(fs.existsSync(`${repo}/ran`), false)
    })

    test('the hooks of a commit', () => {
      const { repo } = project()
      const own = `${repo}/.git/hooks`
      hook(own, 'pre-commit', 'echo pre-commit >> ran')
      hook(own, 'prepare-commit-msg', 'echo "$2" >> ran')
      hook(own, 'commit-msg', 'grep -q good "$1" || { echo bad message >&2; exit 1; }')
      hook(own, 'post-commit', 'echo post-commit >> ran')
      const env = guarded(repo, NO_MAIN)
      const bad = run(repo, env, 'git', 'commit', '--allow-empty', '-m', 'poor')
      assert.notEqual(bad.code, 0)
      assert.match(bad.all, /bad message/)
      fs.rmSync(`${repo}/ran`)
      passed(run(repo, env, 'git', 'commit', '--allow-empty', '-m', 'good'))
      assert.equal(fs.readFileSync(`${repo}/ran`, 'utf8'), 'pre-commit\nmessage\npost-commit\n')
    })

    test('the layout of husky, and a relative folder from a subfolder', () => {
      const { repo } = project()
      git(repo, 'config', 'core.hooksPath', '.husky/_')
      fs.mkdirSync(`${repo}/.husky/_`, { recursive: true })
      fs.writeFileSync(`${repo}/.husky/_/h`, 'n=$(basename "$0")\ns=$(dirname "$(dirname "$0")")/$n\n[ ! -f "$s" ] && exit 0\nsh -e "$s" "$@"\nexit $?\n')
      for (const name of ['pre-commit', 'pre-push', 'commit-msg']) hook(`${repo}/.husky/_`, name, '. "$(dirname "$0")/h"')
      fs.writeFileSync(`${repo}/.husky/pre-commit`, 'echo husky >> ran\n')
      fs.writeFileSync(`${repo}/.husky/pre-push`, 'echo tests fail >&2\nexit 1\n')
      hook(`${repo}/.git/hooks`, 'pre-commit', 'echo not this one >> ran')
      fs.mkdirSync(`${repo}/sub`)
      const env = guarded(repo, NO_MAIN)
      passed(run(`${repo}/sub`, env, 'git', 'commit', '--allow-empty', '-m', 'x'))
      assert.equal(fs.readFileSync(`${repo}/ran`, 'utf8'), 'husky\n')
      const r = run(`${repo}/sub`, env, 'git', 'push')
      assert.notEqual(r.code, 0)
      assert.match(r.all, /tests fail/)
    })

    test('the folder of hooks from the global and from the work tree configuration', () => {
      const { repo } = project()
      const home = `${base}/home two`
      hook(`${home}/global hooks`, 'pre-commit', 'echo global >> ran')
      hook(`${base}/tree hooks`, 'pre-commit', 'echo tree >> ran')
      fs.writeFileSync(`${home}/.gitconfig`, `${fs.readFileSync(`${base}/.gitconfig`, 'utf8')}[core]\n hooksPath = ~/global hooks\n`)
      const env = guarded(repo, NO_MAIN, { ...plain, HOME: home })
      passed(run(repo, env, 'git', 'commit', '--allow-empty', '-m', 'x'))
      git(repo, 'config', 'extensions.worktreeConfig', 'true')
      git(repo, 'config', '--worktree', 'core.hooksPath', `${base}/tree hooks`)
      passed(run(repo, env, 'git', 'commit', '--allow-empty', '-m', 'x'))
      assert.equal(fs.readFileSync(`${repo}/ran`, 'utf8'), 'global\ntree\n')
    })

    test('hooks that git for Windows starts, and those that it cannot', { skip: !WINDOWS }, () => {
      const { repo } = project()
      const file = `${repo}/.git/hooks/pre-commit`
      const results = env => {
        const r = run(repo, env, 'git', 'commit', '--allow-empty', '-m', 'x')
        const ran = fs.existsSync(`${repo}/ran`) && fs.readFileSync(`${repo}/ran`, 'utf8')
        fs.rmSync(`${repo}/ran`, { force: true })
        return { isDone: r.code === 0, ran }
      }
      const node = `require('fs').writeFileSync('ran', process.argv.slice(2).join())`
      for (const [text, isDone] of [
        [`#!/usr/bin/node\n${node}\n`, true],
        [`#!/usr/local/bin/node\r\n${node}\r\n`, true],
        [`#!/usr/bin/env node\n${node}\n`, true],
        [`#!C:/Program Files/none/node.exe\n${node}\n`, true],
        [`#!C:\\Program Files\\none\\node.exe\n${node}\n`, true],
        ['#!/bin/sh\nprintf "%s" "$#" > ran\n', true],
        ['#!/usr/bin/no-such-program\n', false],
      ]) {
        fs.writeFileSync(file, text)
        const without = results(plain)
        assert.equal(without.isDone, isDone, text)
        assert.deepEqual(results(guarded(repo, NO_MAIN)), without, text)
      }
    })

    test('reference-transaction, and a relative folder of hooks in a new work tree', { skip: isOld && 'named as limits in the README' }, () => {
      const { repo } = project()
      git(repo, 'config', 'core.hooksPath', 'own/_')
      hook(`${repo}/own/_`, 'reference-transaction', '[ "$1" != prepared ] || ! grep -q refs/heads/main')
      hook(`${repo}/own/_`, 'post-checkout', `echo "$1" >> '${repo}/ran'`)
      const env = guarded(repo, NO_MAIN)
      assert.notEqual(run(repo, env, 'git', 'branch', '-f', 'main', 'work').code, 0)
      passed(run(repo, env, 'git', 'worktree', 'add', '-q', '-b', 'other', `${repo} tree`))
      assert.match(fs.readFileSync(`${repo}/ran`, 'utf8'), /^0+\n$/)
    })

    test("a setting that names bend-guard's own folder", { skip: !isOld }, () => {
      const { repo } = project()
      git(repo, 'config', 'core.hooksPath', hooks)
      const env = guarded(repo, NO_MAIN)
      passed(run(repo, env, 'git', 'commit', '--allow-empty', '-m', 'x'))
      refused(run(repo, env, 'git', 'push', 'origin', 'work:main'), TO_MAIN)
      passed(run(repo, env, 'git', 'push'))
    })

    test('a hook that is not executable does not run', { skip: WINDOWS && 'Windows has no such bit' }, () => {
      const { repo } = project()
      hook(`${repo}/.git/hooks`, 'pre-push', 'exit 1')
      fs.chmodSync(`${repo}/.git/hooks/pre-push`, 0o644)
      passed(run(repo, guarded(repo, NO_MAIN), 'git', 'push'))
    })

    test('the hooks of the remote, and a remote with a work tree', () => {
      const { repo, remote, second } = project()
      hook(`${remote}/hooks`, 'pre-receive', 'echo the remote says hello')
      const r = run(repo, guarded(repo, NO_MAIN), 'git', 'push')
      passed(r)
      assert.match(r.all, /the remote says hello/)
      const site = `${repo} site`
      git(base, 'clone', '-q', '-b', 'main', remote, site)
      git(site, 'config', 'receive.denyCurrentBranch', 'updateInstead')
      fs.mkdirSync(`${repo} other`)
      passed(run(repo, guarded(`${repo} other`, NO_MAIN), 'git', 'push', site, 'work:main'))
      assert.equal(git(site, 'rev-parse', 'HEAD'), second)
      assert.equal(git(site, 'status', '--porcelain'), '')
    })

    test('clone, rebase, merge and status say nothing new', () => {
      const { repo, remote } = project()
      const env = guarded(repo, BOTH)
      const clone = `${repo} clone`
      for (const [cwd, ...args] of [
        [base, 'clone', '-q', remote, clone],
        [repo, 'checkout', '-q', 'main'],
        [repo, 'merge', '-q', '--no-ff', '-m', 'merge', 'work'],
        [repo, 'checkout', '-q', '-b', 'third', 'work~1'],
        [repo, 'commit', '-q', '--allow-empty', '-m', 'third'],
        [repo, 'rebase', '-q', 'main'],
        [repo, 'status', '--short'],
      ]) {
        const r = run(cwd, env, 'git', ...args)
        assert.equal(r.code, 0, r.all)
        assert.equal(r.all.trim(), '', args.join(' '))
      }
    })
  })

  describe('a program that installs hooks', () => {
    const INSTALL = `h=$(git rev-parse --git-path hooks)
      printf '#!/bin/sh\\necho installed >&2\\n' > new && chmod +x new
      [ ! -f "$h/pre-push" ] || mv "$h/pre-push" "$h/pre-push.old"
      mkdir -p "$h" && cp new "$h/pre-push" && rm -f "$h/pre-commit" && ln -s "$PWD/new" "$h/pre-commit"`

    test("the repository gets them, and bend-guard's stays", { skip: isOld }, () => {
      const { repo } = project()
      const env = guarded(repo, NO_MAIN)
      passed(run(repo, env, 'sh', '-c', INSTALL))
      assert.match(fs.readFileSync(`${repo}/.git/hooks/pre-push`, 'utf8'), /installed/)
      refused(run(repo, env, 'git', 'push', 'origin', 'work:main'), TO_MAIN)
      const r = run(repo, env, 'git', 'push')
      passed(r)
      assert.match(r.all, /installed/)
    })

    test('the folder of the session is made again', { skip: !isOld }, async () => {
      const { repo } = project()
      const env = guarded(repo, NO_MAIN)
      const files = folder => Object.fromEntries(fs.readdirSync(folder).sort().map(name => [name, fs.readFileSync(`${folder}/${name}`, 'utf8')]))
      const [ours, shipped] = [files(hooks), files(`${plugin}/git-hooks`)]
      assert.equal(await keep(), false)
      passed(run(repo, env, 'sh', '-c', INSTALL))
      assert.notDeepEqual(files(hooks), ours)
      const other = `${base}/another session`
      await keepHooks(disk, plugin, other, as)
      assert.deepEqual(files(other), ours)
      assert.equal(await keep(), true)
      assert.deepEqual([files(hooks), files(`${plugin}/git-hooks`)], [ours, shipped])
      assert.match(fs.readFileSync(`${repo}/new`, 'utf8'), /installed/) // where the link led
      refused(run(repo, env, 'git', 'push', 'origin', 'work:main'), TO_MAIN)
      fs.rmSync(`${hooks}/pre-push`)
      assert.equal(await keep(), true)
      assert.equal(await keep(), false)
      refused(run(repo, env, 'git', 'push', 'origin', 'work:main'), TO_MAIN)
    })

    test('the plugin is updated or removed while a session runs', async () => {
      const { repo } = project()
      const env = guarded(repo, NO_MAIN)
      fs.renameSync(`${plugin}/git-hooks`, `${plugin}/gone`)
      try {
        assert.equal(await keep(), false)
        refused(run(repo, env, 'git', 'push', 'origin', 'work:main'), TO_MAIN)
        passed(run(repo, env, 'git', 'push'))
      } finally {
        fs.renameSync(`${plugin}/gone`, `${plugin}/git-hooks`)
      }
    })
  })

  describe('gitEnv', () => {
    test('settings that were there before still hold', () => {
      const { repo } = project()
      hook(`${base}/env/git-hooks`, 'pre-commit', 'echo from the environment >> ran')
      const before = {
        ...plain,
        GIT_CONFIG_PARAMETERS: `'core.hooksPath=${base}/env/git-hooks' 'user.name=Bob' 'user.email=o'\\''neil@example.com'`,
      }
      const env = guarded(repo, NO_MAIN, guarded(repo, NO_FORCE, before))
      passed(run(repo, env, 'git', 'commit', '--allow-empty', '-m', 'x'))
      assert.equal(git(repo, 'log', '-1', '--format=%an %ae'), "Bob o'neil@example.com")
      assert.equal(fs.readFileSync(`${repo}/ran`, 'utf8'), 'from the environment\n')
      refused(run(repo, env, 'git', 'push', 'origin', 'HEAD:main'), TO_MAIN)
    })

    test('a session inside a session, with another version of bend-guard and settings behind it', () => {
      const { repo } = project()
      const outer = { ...plain, ...gitEnv(plain, `${base}/another version`, `${base}/elsewhere`, NO_FORCE, as) }
      outer.GIT_CONFIG_PARAMETERS += ` 'core.hooksPath=${base}/none' 'user.name=Bob'`
      const env = guarded(repo, NO_MAIN, outer)
      assert.doesNotMatch(env.GIT_CONFIG_PARAMETERS, /another version/)
      refused(run(repo, env, 'git', 'push', 'origin', 'HEAD:main'), TO_MAIN)
      passed(run(repo, env, 'git', 'push'))
      assert.equal(run(repo, env, 'git', 'config', 'user.name').out, 'Bob')
    })

    test('a setting of the repository does not switch the rule off', () => {
      const { repo } = project()
      git(repo, 'config', 'hook.bend-guard.enabled', 'false')
      git(repo, 'config', 'core.hooksPath', '/dev/null')
      refused(run(repo, guarded(repo, NO_MAIN), 'git', 'push', 'origin', 'work:main'), TO_MAIN)
    })

    test('each line of git config --list has a name and a value', () => {
      const { repo } = project()
      const { out } = run(repo, guarded(repo, NO_MAIN), 'git', 'config', '--list')
      assert.deepEqual(out.split('\n').filter(line => !line.includes('=')), [])
    })

    test('the rules are gone in the middle of a session', () => {
      const { repo } = project()
      hook(`${repo}/.git/hooks`, 'pre-push', 'echo own hook >&2')
      const r = run(repo, { ...guarded(repo, BOTH), BEND_GUARD_NO_PUSH: '', BEND_GUARD_NO_FORCE: '' }, 'git', 'push', '--force', 'origin', 'work:main')
      passed(r)
      assert.match(r.all, /own hook/)
    })
  })
})

test('gitEnv: the variables, and none without a rule about pushes', () => {
  assert.deepEqual(gitEnv({}, '/p', '/r', [{ kind: 'NoChange', path: 'specs' }], 'git version 2.54.0'), {})
  assert.deepEqual(gitEnv({}, "/p'q", '/r', NO_MAIN, 'git version 2.51.2.windows.1'), {
    GIT_CONFIG_PARAMETERS: "'bend-guard.hook=1' 'core.hooksPath=/p'\\''q' 'bend-guard.hook=1'",
    BEND_GUARD_NO_PUSH: 'main\nrelease/1.0',
    BEND_GUARD_NO_FORCE: '',
    BEND_GUARD_ROOT: '/r',
  })
  const env = gitEnv({ GIT_CONFIG_PARAMETERS: "'a.b=c'" }, '/p', '/r', NO_FORCE, 'git version 2.54.0')
  assert.equal(env.GIT_CONFIG_PARAMETERS, "'a.b=c' 'bend-guard.hook=1' 'hook.bend-guard.enabled=true' 'hook.bend-guard.event=pre-push' 'hook.bend-guard.command=. '\\''/p/push.sh'\\''' 'bend-guard.hook=1'")
  assert.equal(env.BEND_GUARD_NO_FORCE, '1')
  assert.deepEqual(gitEnv(env, '/p', '/r', NO_FORCE, 'git version 2.54.0'), env)
})

test('which git has settings for hooks', () => {
  const versions = ['', 'git version 2.9.5', 'git version 2.39.5 (Apple Git-154)', 'git version 2.53.1', 'git version 2.54.0.windows.1', 'git version 2.100.0', 'git version 3.0.0']
  assert.deepEqual(versions.map(hasHookSettings), [false, false, false, false, true, true, true])
})
