# The checker

The files in this folder answer each call of Claude's before it runs: `Allow`, or `Deny` with a reason. They also say what to do with a protected file that a call has changed. They are written in [Bend](https://github.com/bendlang/bend), a language in which a program and the proofs about it stand side by side. `tools/build.sh` checks the proofs and compiles the program to `hooks/policy.mjs`.

The checker refuses what it can read and what a rule forbids. A call that it cannot read is allowed, because the plugin looks at the protected files after every call.

## From a call to an answer

1. `ModelTools` finds the tool in a table. For most tools the arguments name the paths. The text of a shell command goes to `ModelShell`.
2. `Lex` cuts the text into simple commands, each with its words and redirects. Variables that the text sets itself are filled in. A value of more than 10,000 characters is not known.
3. `ModelShell` reads one command after the other, from the folders that the shell can be in by then. `Words` takes the commands out of its words, and reads a command in a loop once for each value. `ModelFiles`, `ModelPwsh` and `ModelGit` know what each program does.
4. The texts that a command hands to a shell, and the commands that it runs, come next in the list of commands. So everything below is read by the same reader.
5. The result is a meaning: a list of actions such as `Write{path}`, `DeleteTree{path}` or `GitPush{...}`. It is `Known` when everything was understood. Otherwise it is `Unknown`, with the actions of the parts that were. When only the place is not known, as in `cat "$F"`, the action has the path `Path.nowhere`, which breaks no rule. A recursive delete of such a place is `HiddenDelete`, and so is one that is seen in the text of code that is not read. Only `TreeDeleteOnlyUnder` refuses that.
6. `Guard.run_m` gives the answer for these actions under the table of rules. `Answer` puts these steps together.

`Guard` sees only the actions, not the text. So the laws hold for every meaning, however it was read. **What no law covers is the reading:** that `rm -rf x` becomes `DeleteTree{x}`. The cases in `tests/corpus` are there for that.

| File | |
|---|---|
| `base/Policy.bend` | the three functions that the plugin calls |
| `core/Types.bend` | path, action, meaning, rule, call, verdict |
| `core/Guard.bend` | the policy, and the reasons that Claude reads |
| `core/Protect.bend` | bend-guard's own files |
| `core/Repair.bend` | what to do with a protected path after a call |
| `core/Answer.bend` | from a call to its meaning and to the answer |
| `core/ModelTools.bend` | the tools of Claude Code |
| `core/ModelShell.bend` | the text of a shell command, and the folders of the shell |
| `core/ModelFiles.bend`, `ModelPwsh.bend`, `ModelGit.bend` | programs, cmdlets, git |
| `core/Model.bend` | what these share: meanings, tables, flags, paths, moves |
| `core/Lex.bend` | bash and PowerShell, cut into commands |
| `core/Words.bend` | commands in the words of a command, and the values of a loop |
| `core/Deletes.bend` | looks for a recursive delete in code that is not read |
| `core/Path.bend`, `Text.bend`, `Call.bend`, `Meaning.bend`, `Verdict.bend` | helpers for each of these |
| `laws/*/LAWS.bend`, `PROOF.bend` | what is proven, in plain words and in Bend, and the proofs |

### To teach it a command

Most commands are a row of a table: `programs()` in `ModelFiles`, `params()` and `cmdlets()` in `ModelPwsh`, `commands()` in `ModelGit`, `tools()` in `ModelTools`. A row holds the names and what the command does with its words. Name the flags that have a value; every other flag counts as one without. (In `params()` it is the other way round: there the switches are named.) Then add cases to `tests/corpus`.

### A text inside a command

`$( ... )`, backticks, `<( ... )`, `bash -c`, `eval`, `cmd /c`, a heredoc or here-string for a shell, `echo ... | bash`, `trap`, `git rebase --exec`, `xargs`, `find -exec`: `ModelShell.runs` gives the texts and the commands, and `ModelShell.before` puts them in front of the commands to come, between `Sep.Enter` and `Sep.Leave`. These two work like the parentheses of a subshell. Only `eval` has none, because its `cd` counts.

`Model.Feed` is what comes through a `|`: the text when it is known (`echo`, `cat <<EOF`), or the paths (`find`, `ls`, `fd`, `git ls-files`, `grep -r`, `grep -l`), and whether a program that is not read prints it. What such a program prints is `Print{path}` and not `Write{path}`, so that `make > build/log.txt` is no edit by hand.

In the block of `ForEach-Object` and `Where-Object`, and in `while read f`, the paths from the `|` are what `$_` and `$f` stand for. `Lex` writes the character `Lex.item` for the variable, and `Words.fill` puts the paths of the innermost `Frame.Each` there.

Python, JavaScript, Ruby, Perl and PHP are not read. `Deletes` looks in the code after `-c` or `-e` and in a heredoc for calls such as `rmtree`, and for `rm -rf` after a word that starts a program. In the words of a program that is not known, only `rm`, `bash`, `python` and their like count, when they stand as words of their own (`ModelShell.tail`). In `ssh`, `docker`, `aws` and what else works somewhere else (`ModelFiles.away`) nothing is looked for, nor behind such a word.

### The output of a command in a word

In bash `$(find dist -name x)` is a file in `dist`, and so is that of `ls`, `grep -l`, `rg -l`, `fd` and `git ls-files` (`Words.found`). In PowerShell `Lex.ps.prints` tells what `Join-Path`, `Get-Location`, `Get-ChildItem` and a quoted text print, in `( )`, in `@( )` and behind `$name =`. What every other command prints is not known.

### How much is read

A text can run itself again and again, and a loop can hold a loop. So `Run.left` says how much text may still be read again. After that a text is only searched, and the variable of a loop has no value.

### The folder of the shell

`ModelShell` carries a list of folders that the shell can be in, because `cd x` can fail: after `cd x; rm y` both `x/y` and `y` count. The old folder is dropped after `cd x && ...`, `cd x || exit`, `cd x || { ...; exit; }` and `set -e`, after `if cd x; then`, and when the `cd` cannot fail: it goes up, or to a folder above the one where the shell began. A `cd` that brings the shell back to where it began does so in every case, because `cd ..` undoes a `cd` that perhaps failed. Of more than 8 folders only the likeliest one is followed, and the others are not known. `cd -`, `popd` and the `)` of a subshell bring back the folders from before. `$PWD` has its value until the first `cd`; after that it is `.`.

A function is read where it is written, from the folder where the shell is then, and its `cd` ends at its `}`. In PowerShell `if ($?) {` and `-ErrorAction Stop` count as `&&` does.

A `cd` to a full path is taken to succeed. Most work in another folder begins with one, and with both folders in play a rule about `README.md` would refuse `cd ~/other; echo x > README.md`. Only for a recursive delete, and for what stands after `||`, the old folder counts there too.

When these actions break a rule, `Answer.finer` reads the call again as if no `cd` fails. If that gives fewer actions, they come first, then `CdFailed`, then all of them. So `Guard` sees that a rule is broken only in the case of a failed `cd`, and the reason says so. For BEND_RULES.md and bend-guard's own folder that case does not count, because the plugin puts them back: `cd build; rm -rf *` is no matter of BEND_RULES.md.

### Paths

`Path.norm` gives all spellings of a path one form: the letters A to Z in lower case, `..` followed. On Windows the dots and spaces at the end of a part and what comes after a `:` are cut off, and `/c/x`, `/mnt/c/x` and `//?/C:/x` are `C:/x`. When the home folder starts with `/`, every full path does, and there are no drives. The path of a rule goes through the same steps (`Path.child`).

Lower case holds on every system, because most disks of macOS do not tell `A` from `a`. So on Linux a command that touches `Specs/` is refused by a rule about `specs/`.

A part that is not known (`Path.hole`) stays in the path when something known stands before it: `dist/a-$V.js` is a file in `dist`, and `tmp/$X` a place in `tmp`. A path that begins with such a part is not known.

A wildcard stays in the path as it is written: `rm specs/*.md` deletes `specs/*.md`, which is in `specs`. Only a `*` at the end of a recursive delete or a move stands for the whole folder. Not seen are links, arrays of bash, short names such as `BEND_R~1.MD`, wildcards and braces that stand for a protected name (`rm BEND_*`, `rm {specs,docs}/a.md`), `\\server\share`, and a protected path that is only handed to a program (`python x.py .env`).

## Build and check

    tools/fetch-bend.sh <folder>    download Bend and Lean for Linux x64; prints the folders for the PATH
    tools/build.sh                  prove everything, write hooks/policy.mjs
    tools/build.sh --check          prove everything, compare with hooks/policy.mjs

For one file, in its own folder:

    bend Lex.bend --check-only      types, and that every recursion ends
    bend PROOF.bend --check-only    the proofs, by Bend's checker
    bend PROOF.bend --verdict       the proofs, by the kernel that is proven in Lean
    bend Policy.bend -o out.mjs     compile

`ALL PROOFS CHECK` means that all is well. A fault ends with exit code 1 and `SOME PROOFS FAIL`, and then:

| Output | |
|---|---|
| `1 TODO found.` | a law without a proof, or a hole |
| `expected`, `observed`, `Location` | a false proof, or a fault in a type |
| `1 def relies on unsafe or foreign code` | `@unsafe`, or a body in another language (`-o` compiles it without a word) |

Before `tools/build.sh` starts Bend, it refuses `@unsafe`, holes, imports of anything but the files here, and a law without a proof of its name.

## Writing Bend here

- `import ./Types.bend as T`, and every other file under its own name: `import ./Path.bend as Path`. (`base/Policy.bend` imports `Repair.bend` as `Mend`, because it has a def `Repair.steps` itself.)
- A def stands above its first use, and two defs cannot call each other. A helper is named after the def that it serves: `split.go`, `norm.fin`.
- The name of a constructor counts in all files and in Bend's own library, which has `Done`, `Key`, `Text`, `Some` and more. A dot makes it free: `Sep.And{}`. `is` and `Kind` are keywords.
- A value can be used once. `+x` allows more; `-x` is there for the types only.
- `match` takes parameters and fields, not a computed value. Give the value to a helper that matches its parameter:

      def pick(b: Bool, x: T.Meaning, y: T.Meaning) -> T.Meaning:
        match b:
          case True{}:
            x
          case False{}:
            y

- A `match` on several parameters names them in the order of the def, and nothing stands before it, not even a `+x = ...`.
- In a recursion the first argument that changes has to be a part of what was matched. So the text or the list comes first, and what is collected comes after it.

### What compiles well

- **Names are compared in a table,** `[Model.Row{["cp", "scp"], ...}, ...]` with `Model.find`. A `match` on many names costs the checker gigabytes of memory.
- **What goes through words or characters is a loop** that collects its result in a parameter. A call that is not the last thing in a def uses the stack of JavaScript, which holds some thousand levels. `&&` and `||` compute both sides, so `f(h) || go(t)` is no loop. A text of 100 kB can have 20,000 actions; when the stack ends, the plugin takes the call for one that cannot be read.
- **A loop over a text does not match on a character.** After `case SCon{Chr{58}, t}`, a case below that uses the character puts it together again from 32 bits, at every step. Carry a Bool for the head of the text with the loop (`slash_head` in `Path`, `Text.head_is`), or a class of characters (`k.of` in `Lex`).

## The laws

| Folder | |
|---|---|
| `rules` | for each kind of rule: a call that breaks it is refused, wherever the rule stands in the table |
| `guard` | a call that changes bend-guard's own files, not only if a `cd` fails, is refused; one that has nothing to do with the rules is allowed; `NoEdit` lets deletes and the output of programs through; a folder that holds a no-read path can be read |
| `policy` | the answer to a call is the policy applied to its meaning, and nothing else |
| `repair` | a changed path is as approved after the repair, the others are not touched, and nothing is overwritten that was not kept |
| `path` | a path in a folder is in what the folder is in; a rule's path is in its project and is read like the paths of a call |
| `lex` | a variable has the value that it was set to |
| `verdict` | two answers together allow when both allow |

How the proofs go:

- A fact is an equation, `{Path.under(p, z) == True{} : Bool}`. `{==}` proves it when both sides compute to the same.
- A `match` in a proof splits the claim. Every constructor is written out: after `case _:` a function that matches on the value cannot compute.
- A computed Bool cannot be matched, so a helper takes it as a parameter and gives a function from the hypothesis to the claim: `and_l`, `and_r` and `or_l` in `laws/path`, `or_case` in `laws/rules`, `or_false` in `laws/guard`.
- A rule law takes two steps. A rule that is broken gives `Deny`, and every rule and project around it keeps that (`in_table`). An action that the law speaks of breaks the rule (`changes_hit`, `writes_edit`, `reads_read`, `tree_mem`, `push_mem`).
- Each check of the policy goes through the actions with `met`, which says whether one was met. `hit_met` and its like: it stays so to the end of the list.
- `quiet` goes the other way: an action that has nothing to do with a place gives `False` in each check.

## The compiled module

`hooks/policy.mjs` exports one object. Its keys are the defs of `base/Policy.bend` as they are written there; the keys with a `:` are the defs of the other files. How the values look in JavaScript stands in `hooks/types.ts`.
