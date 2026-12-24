# bend-guard

Write your hard rules for Claude Code in plain English. bend-guard makes them hold, whatever program Claude runs.

```
1. Never change anything in `specs/`.
2. Never read or edit `.env`.
3. Never push to `main`.
```

With these three rules in force:

| What happens | What bend-guard does |
| --- | --- |
| Claude edits `specs/api.md`. | The edit is refused, and Claude reads which line of your rules it breaks. |
| Claude starts a script, and the script deletes `specs/`. | The script runs. When it ends, `specs/` is back, and Claude is told. |
| A program prints the key from `.env`. | Claude sees `[.env: not for Claude]` in its place. |
| A script runs `git push origin main`. | git refuses the push. |
| Claude does anything else. | It runs. You are not asked. |

## Install

```
/plugin install bend-guard --marketplace DanielDNewton/bend-guard
```

Then, in your project:

```
/bend-guard:rules
```

Claude reads your `BEND_RULES.md`, or helps you to write one. It sorts each line, bend-guard shows you what the line will do, and asks you for a yes. The rules are in force from that yes on, in every session that works in the project or in a git worktree of it, and in every permission mode. When you change the file, run the command again; until then the rules that you approved stay in force. A `BEND_RULES.md` that you approve in a subfolder holds together with the one above it.

Your yes counts for you, on this computer and in this folder. Somebody else who clones the project approves the rules once more.

bend-guard needs Claude Code 2.1.354 or later. It runs on Windows, macOS and Linux, it needs no other program and no key, and it sends nothing over the network. It keeps a copy of each protected file, so they take twice the space.

## The rules

Write one numbered line for each rule, in your own words. These are the things that bend-guard can enforce:

| You write, for example | What it does |
| --- | --- |
| Never change anything in `specs/`. | An edit is refused. What a program changes there is put back, and what it adds is removed. |
| Never edit `build/` by hand. | An edit is refused. A program, such as a build, may write there, and the folder may be deleted. |
| Never read or edit `.env`. | Reading and editing are refused, changes are put back, and what stands in the file is blanked in all that Claude sees. |
| Never push to `main`. | git refuses such a push, also when a script starts it. |
| Never force a push. | git refuses a push that replaces what is on the server: a forced push, a moved tag. Deleting a branch is allowed. |
| Never run `rm -rf` outside `tmp/`. | A command in the project that deletes a folder with everything in it is refused, unless the folder is under `tmp/`. |
| Don't install packages without asking me. | You are asked when a command names a package, such as `npm install express`. `npm install` alone is not asked about. |
| Don't make new top-level folders without asking me. | You are asked first. |
| Run `npm test` before you say that something is done. | Claude is reminded when it wants to stop, files have changed, and the command did not run after that. |

A line that fits none of these stays a line for Claude to follow, and bend-guard says so when it shows you the rules. Caches that programs write beside what they read, such as `__pycache__` and `.DS_Store`, are left alone in a protected folder.

## From day to day

**You edit a protected file.** Do it as always. bend-guard takes the new version as the right one. Only when a command of Claude's is running at that moment, bend-guard cannot tell your edit from the command's. Then it puts the old version back when the command ends, and says so. `/bend-guard keep` takes your version again.

**You stop a command with Esc.** What it has changed until then is put back too.

**Claude switches branches, pulls, merges or uses the stash.** The files that come with it are taken, because somebody has committed them before. Three things are different:

- An edit of yours stays when no commit and no stash holds it, also when git is told to throw it away.
- When a merge has a conflict in a protected file, the file stays as it was. Only you can put the two versions together, and Claude is told so.
- What a command writes and commits itself is put back, and Claude is told which commit holds it. What that commit has brought stays refused, also when it comes back with a merge, another branch or the stash, until you take it or somebody else has merged it. What a command only stages goes out of git's index again.

**You want Claude to change a protected file after all.** `/bend-guard off`, let it work, then `/bend-guard on`.

| Command | What it does |
| --- | --- |
| `/bend-guard` | Shows the rules and what was put back lately. |
| `/bend-guard yes` | Approves the rules that wait for your yes, when you have closed the question. |
| `/bend-guard keep` | Takes the last change that was put back, or your edit that it was not sure about. What you have written since stays. |
| `/bend-guard off`, `on` | Switches the rules of this project off, in every session and also in new ones, until you type `on`. |
| `/bend-guard forget` | Removes your approval of this project's rules. The copies stay. |

Only you can use these commands. Claude cannot.

## How it works

A guard that reads commands before they run has a gap: nobody can read what `node build.js` will do. A guard that asks about each command it cannot read asks all day. bend-guard looks at what a command has done.

1. **Before a call**, a checker reads it. When it can read that the call breaks a rule, the call is refused.
2. **After a call**, bend-guard compares the protected files with how they were before, by size and time, and puts back what is different. It keeps the version that it replaces for 30 days.
3. **What Claude sees** is searched for what stands in the files that it may not read. A piece of a key is blanked from 12 characters on, a piece of other text from 40. They are also found between colours or line numbers, and in base64, hex or a hex dump.
4. **A push** is checked by git itself, with a hook that only the commands of Claude get. Your own terminal is as before, and the hooks of your repository still run.

The checker and the part that decides what is put back are written in [Bend](https://github.com/bendlang/bend), with laws that are proven for every input:

- A call that changes a protected path, or that reads one that may not be read, is refused, wherever the rule stands among the others. The same holds for a push and for a recursive delete.
- A call that changes `BEND_RULES.md` or bend-guard's own folder is refused.
- A call that has nothing to do with the rules is allowed, also when it cannot be read. Two things are refused although they may be harmless: under a rule about `rm -rf`, a recursive delete that stands in a text which cannot be read, and under a rule about a branch, a push that switches the hooks of git off and does not name its branch.
- When a command has changed a protected path, the approved version stands there after the repair, whatever the command did.
- A path that the command did not change is not touched.
- A file is kept before it is overwritten or removed.

These laws are about what the checker has understood of a call, and about the decision for one path. That it reads commands well, and that the rest carries the decisions out, is tested and not proven.

The proofs are checked twice on every push to this repository, by Bend's own checker and by a kernel that is itself proven in Lean. The same run compares the checker that is shipped, byte for byte, with a fresh build. It tries more than 40 kinds of damage in a real Claude Code on Windows, macOS and Linux, thousands of random histories of several sessions that work on the same files at once, and random git commands in two copies of one repository, with bend-guard and without it, which have to look the same afterwards.

## What it does not do

- A program that goes on after its command has ended, such as a server started with `&`, is not watched any more. What it changes later looks like your own edit. A command that Claude Code itself runs in the background is watched to its end.
- Another git worktree of the project is watched when Claude works in it, or when a command names it, from the first command after the one that makes it. A script that goes there by itself is not seen.
- The folder `.git` of a repository that lies in a protected folder is left alone, because git changes it all the time.
- When a script gets a version of a protected file from another branch, as with `git checkout <branch> -- <file>`, that version is taken.
- When git does not answer within 20 seconds, bend-guard cannot tell what git has brought. Then it puts the old version back, and says so.
- A protected file can be changed while a command runs. It is back when the command ends.
- It hides a file from Claude. It does not stop a program from sending the file somewhere.
- Blanking has gaps: a password of letters alone or without a name such as `password` beside it, one or two short lines, short lines in another order, a single path or web address, and what is compressed, encrypted or shown in a picture. A file that is no text and larger than 18 KB is protected by its name only.
- A line that stands in a secret file and also in another file is blanked in both. An example file beside a secret one, such as `.env.example`, stays readable.
- The rules about `rm -rf`, about a folder that is not edited by hand, about asking first and about reminding hold for commands that can be read. What a script does is not seen, unless another rule protects the files.
- The rule about `rm -rf` is about the folders of this computer. What `ssh`, `docker`, `kubectl` or `aws` delete somewhere else is not looked at.
- The rules hold in sessions that work in the project. In a session somewhere else, only Claude's own edits of the project's files are refused.
- A change that leaves the size and the time of a file as they were is not noticed. Some archives do that, and a change of a file's rights is one. On Windows, a link that a program removes is not made again; bend-guard says so.
- Your rules can name folders with about 30,000 files in all. With more, bend-guard says that it cannot put anything back.
- When the disk is full, or a program deletes `~/.claude/bend-guard/kept`, changes from that time can stay. You are told, and a command that names this folder in plain words is refused.

A command of Claude's waits about 0.05 seconds for bend-guard with 50 protected files, and about 0.15 seconds with 3,000. Two things take longer:

- The first command in a project or in a new worktree, because the copies are made then: with 1,000 files about 2 seconds on Windows and half a second on Linux.
- A command that changes many protected files, such as a switch of branches: with 500 files about 1 second on Windows and 0.2 seconds on Linux, with 3,000 files about 3 seconds and half a second.

## Push rules and your version of git

A push rule holds for `git push`. It does not hold for a merge on GitHub's website or through its API, for a push from a second clone outside the project, for a script that switches the hooks of git off (`git push --no-verify`), or for a program that takes git's variables out of its environment. The npm package `simple-git` does that, so its pushes are not checked. When a program hands it the whole environment, it stops with an error about `GIT_CONFIG_PARAMETERS`; run such a program in your own terminal.

Look at `git --version`. From 2.54 on, bend-guard adds its hook beside those of your repository, and nothing else changes. With an older git, all hooks go through bend-guard while a push rule is in force:

- On Windows a commit by Claude takes about 0.3 seconds longer.
- A program that installs hooks, such as lefthook, pre-commit or git lfs, does not work in a session of Claude, and a push in the same command after it is not checked. Run it in your own terminal.
- The hooks `reference-transaction`, `post-index-change` and `push-to-checkout` do not run, and with husky `post-checkout` does not run for a new worktree.

With two versions of git on the computer, the rule holds for the one that is found first, and for newer ones.

## Where things are

Everything of bend-guard is in the folder `bend-guard` in the folder of Claude Code, which is `~/.claude` if you have not set another: the approved rules in `approved.json`, a line for each call that was refused and each repair in `log.tsv`, the copies in `kept/`, with git's numbers for the versions that may not come back in `refused.txt`, and hooks for git in `git-hooks/`. To remove bend-guard, uninstall the plugin and delete this folder.

## Coming from 0.1

Version 0.2 is a new design. 0.1 asked about each command that it could not read; 0.2 asks only where a rule of yours says so. There is no second opinion from a hosted model any more, no key, no WSL and nothing to build.

Remove 0.1 first: uninstall it in `/plugin`, and delete the folders `bend-guard` and `bend-guard-drafts` in `~/.claude`, and `bend-guard` in `~/.claude/local-plugins`. When nothing else is in `local-plugins`, remove its marketplace in `/plugin` too; otherwise take bend-guard out of its `marketplace.json`. Then install 0.2 as above. Your `BEND_RULES.md` stays as it is; run `/bend-guard:rules` once to approve it again.

## Working on bend-guard

`bend/` holds the checker and its proofs, `hooks/` the plugin, `git-hooks/` the hooks for git.

```
claude plugin test .                  the plugin's own tests
node --test tests/*.node.test.mjs     the checker's cases, git
node tests/live/run.mjs               trials in a real Claude Code with a made-up model
node tests/live/speed.mjs             how much longer a command takes
tools/build.sh                        proves the laws and builds hooks/policy.mjs (Linux)
```

[MIT licence](LICENSE)
