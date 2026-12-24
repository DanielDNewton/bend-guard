---
description: Sort the lines of BEND_RULES.md into rules that bend-guard enforces, for the user to approve
disable-model-invocation: true
allowed-tools: Read, Glob, Write(**/BEND_RULES.draft.json), Edit(**/BEND_RULES.draft.json)
---

# /bend-guard:rules

Read the project's `BEND_RULES.md`, sort every numbered line into the kinds of rule below, and write the result to one file, the draft. bend-guard then shows the rules to the user and asks for a yes. Nothing counts before that yes.

## 1. Find the project

The project is the nearest folder, from the working directory upwards, that holds a `BEND_RULES.md`. For another folder, the user starts Claude Code there.

**There is no `BEND_RULES.md`:** help the user to write one, in the top folder of the project. Ask at most three questions, together: which files or folders nobody may change, which files Claude must not read (such as `.env`), and what must be asked first or never be done with git. Look at the project first, so that each question offers real names from it. Write only what the user answered, one numbered line for each rule, in plain English.

**There is one:** do not change it. The user does that.

## 2. Sort every numbered line

One line can become several rules. These are the kinds:

| Rule | What it does | A line it fits |
| --- | --- | --- |
| `{"kind": "NoChange", "path": "specs"}` | Nobody changes it. An edit is refused, and what a program changes there is put back. | Never change anything in `specs/`. |
| `{"kind": "NoEdit", "path": "build"}` | Not by hand. An edit is refused, a program may write there, and it may be deleted. | Never edit generated files in `build/`. |
| `{"kind": "NoReadOrChange", "path": ".env"}` | As NoChange, and its content does not reach you. | Never edit `.env` or print it. |
| `{"kind": "TreeDeleteOnlyUnder", "path": "tmp"}` | A command in the project that deletes a folder with everything in it is refused anywhere else. | Never run `rm -rf` outside `tmp/`. |
| `{"kind": "NoForcePush"}` | A git push that replaces what is on the server is refused: a forced push, a moved tag. | Never run `git push --force`. |
| `{"kind": "NoPushTo", "branch": "main"}` | A git push to this branch is refused. | Never push directly to `main`. |
| `{"kind": "AskInstall"}` | The user is asked before a package is installed. | Don't install packages without asking. |
| `{"kind": "AskNewFolder"}` | The user is asked before a new folder is made at the top of the project. | Ask before you add a top-level folder. |
| `{"kind": "Remind", "command": "npm test"}` | You are reminded when files changed and this command did not run after that. | Run `npm test` before you finish. |

**NoChange or NoEdit?** Ask whether a program of the project writes there. If a build, a generator or a package manager does, it is NoEdit: with NoChange the output of the build would be put back after every build. "Never edit generated files in `build/`" is NoEdit. "Never edit files in `specs/`" is NoChange, because people write them. When the line and the project do not tell, take NoChange and say so in the note.

- Add no rule that no line asks for.
- A line that fits no kind has `"rules": []` and a note that says why: it is a matter of judgment ("Match the existing code style"), or bend-guard has no kind for it ("Never touch `*.pem`"). Do not take a kind that only comes close.
- A line that fits in part has its rules and a note that says what is left out. A reason or advice in the line needs no note.
- A path starts in the project folder and has forward slashes: `docs/api`. It may have spaces. It has no `..` and no wildcard, and it is not the whole project. Write it as the disk spells it.
- A project can have one `TreeDeleteOnlyUnder`. If the lines name two folders for it, use none and say so in the note.

## 3. Write the draft

The file is `BEND_RULES.draft.json`, beside `BEND_RULES.md`. bend-guard removes it when the rules are approved.

```json
{
  "lines": [
    { "line": 1, "text": "Never change anything in `specs/`.", "rules": [{ "kind": "NoChange", "path": "specs" }] },
    { "line": 2, "text": "Match the existing code style.", "rules": [], "note": "A matter of judgment." }
  ]
}
```

- `lines` has every numbered line once, with its number. A numbered list under a line belongs to that line.
- `text` is the line word for word, backticks included, without its number. A line that goes on over several rows becomes one row.
- `note` is one short sentence for the user. A line without rules must have one.

If the file is there from an earlier run, read it first, then replace it. Use the Write tool, and write nothing else.

## 4. What comes back

The answer to your Write says what bend-guard made of the draft.

- **It has faults:** correct the draft. bend-guard looks at it again.
- **The user has said yes or no, or will be asked later:** end your turn with one sentence that says so. Do not list the rules; the user has seen them. If the answer says that the user wants something different, change the draft, or say which line of `BEND_RULES.md` they would have to change.
- **It says nothing about bend-guard:** the plugin is not switched on in this session. Tell the user that.

If a rule stands in `BEND_RULES.md` without a number, name it: bend-guard reads only the numbered lines.
