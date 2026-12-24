# bend-guard: the types that the parts share. Every other file imports this one as T.

import Base

type Path is Data:
  # drive: "c" for C:, "" where full paths start with / (Linux, macOS), "?" for
  # a place that is not known. segs: lower case, no "", "." or ".."; a wildcard
  # (* ? [) stays in them as it is written.
  Path{drive: String, segs: List<&2, String>}

type Action is Data:
  Read{path: Path}          # the content of one file
  ReadTree{path: Path}      # the content of everything at or below path
  ListDir{path: Path}       # names only
  Write{path: Path}         # exactly this path
  Print{path: Path}         # the same, but it is what a program prints
  WriteTree{path: Path}     # this path or anything below it
  Delete{path: Path}        # exactly this path
  DeleteTree{path: Path}    # this path with everything below it
  HiddenDelete{}            # a recursive delete in a command that could not be read
  MoveFrom{path: Path}      # this path with everything below it goes to another place
  MakeDir{path: Path}
  ChangeDir{path: Path}     # cd in a shell command
  GitRead{}
  GitRef{}                  # a commit, a branch, a tag, the index: no file of the project changes
  # refs: the branches that the command names. blind: it names none, and git's
  # hooks do not see the push either
  GitPush{dir: Path, force: Bool, refs: List<&2, String>, blind: Bool}
  NpmInstall{pkgs: List<&2, String>}
  RunScript{name: String}
  Inert{}
  CdFailed{ps: Bool}        # what follows is done only if a cd failed. ps: in PowerShell

type Meaning is Data:
  Known{actions: List<&2, Action>}
  Unknown{why: String, known: List<&2, Action>}   # known: what the parts do that were understood

type Shell is Data:
  Bash{}
  Pwsh{}

type Redir is Data:
  ToFile{path: String}
  FromFile{path: String}

type Arg is Data:
  Arg{key: String, value: String}

type Rule is Data:
  # rel: a path from the project's folder
  NoChange{rel: String}
  NoEdit{rel: String}       # not by hand: a program may write there, and it may be deleted
  NoReadOrChange{rel: String}
  TreeDeleteOnlyUnder{rel: String}
  NoForcePush{}
  NoPushTo{branch: String}

type Call is Data:
  # cwds: the folders that the shell can be in, the likeliest first; [] when not known.
  # state: bend-guard's own folder. Paths as the system spells them.
  Call{tool: String, args: List<&2, Arg>, cwds: List<&2, String>, root: String, home: String, state: String, rules: List<&2, Rule>}

# what the policy knows of a call besides its meaning
type Ctx is Data:
  Ctx{root: Path, state: Path, cwd: Path}

type Project is Data:
  Project{root: Path, rules: List<&2, Rule>}

type Verdict is Data:
  Allow{}
  Deny{reason: String}
