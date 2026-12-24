# bend-guard: what the text of a shell command does. The text is cut into simple
# commands; each is read from the folders that the shell can be in by then. The texts that a
# command hands to a shell, and the commands that it runs, are read after it in the same way.

import Base
import ./Types.bend as T
import ./Path.bend as Path
import ./Meaning.bend as Meaning
import ./Lex.bend as Lex
import ./Words.bend as Words
import ./Text.bend as Text
import ./Model.bend as Model
import ./ModelFiles.bend as ModelFiles
import ./ModelPwsh.bend as ModelPwsh
import ./ModelGit.bend as ModelGit

# ---------------------------------------------------------------------------
# Words that stand before a command and run it (bash). val: their short flags with
# a value; n: how many words of their own come after the flags.

type Wrap is Data:
  Wrap.No{}
  Wrap{val: String, n: Nat}

def wraps() -> List<&2, Model.Row<Wrap>>:
  [Model.Row{["timeout"], Wrap{"sk", 1n}},
   Model.Row{["sudo"], Wrap{"ugpCDhrtTR", 0n}},
   Model.Row{["env"], Wrap{"uCS", 0n}},
   Model.Row{["nice"], Wrap{"n", 0n}},
   Model.Row{["stdbuf"], Wrap{"ioe", 0n}},
   Model.Row{["time", "nohup", "command", "exec", "builtin", "if", "then", "elif", "else", "while", "until", "do", "!", "{"], Wrap{"", 0n}}]

# Head: the name of a command comes next. Opts: the words of a wrapper. Value: the
# value of its flag. In: the words of the command itself, reversed.
type At is Data:
  At.Head{}
  At.Opts{val: String, n: Nat}
  At.Value{val: String, n: Nat}
  At.In{acc: List<&2, String>}

def head.k(asg: Bool, w: Wrap, name: String) -> At:
  match asg w:
    case True{} _:
      At.Head{}
    case False{} Wrap{val, n}:
      At.Opts{val, n}
    case False{} Wrap.No{}:
      At.In{[name]}

# a variable that is set for one command only is passed over
def head(+w: String) -> At:
  head.k(Lex.assigns(w), Model.find(Wrap, wraps(), w, Wrap.No{}), w)

# w is one flag of val and nothing else: its value comes next
def alone(w: String, +val: String) -> Bool:
  match w:
    case SCon{d, SCon{c, SNil{}}}:
      Text.has_char(val, c)
    case _:
      False{}

def opts(dash: Bool, wants: Bool, +w: String, val: String, n: Nat) -> At:
  match dash wants n:
    case True{} True{} m:
      At.Value{val, m}
    case True{} False{} m:
      At.Opts{val, m}
    case False{} _ 1n+m:
      At.Opts{val, m}
    case False{} _ 0n:
      head(w)

def unwrap.step(st: At, +w: String) -> At:
  match st:
    case At.Head{}:
      head(w)
    case At.Opts{+val, n}:
      opts(String.starts_with(w, "-"), alone(w, val), w, val, n)
    case At.Value{val, n}:
      At.Opts{val, n}
    case At.In{acc}:
      At.In{w <> acc}

def unwrap.go(ws: List<&2, String>, st: At) -> List<&2, String>:
  match ws st:
    case Nil{} At.In{acc}:
      List.reverse(&2, String, acc)
    case Nil{} _:
      []
    case w <> t a:
      unwrap.go(t, unwrap.step(a, w))

# what comes after $name = in PowerShell, and after if exist x or if not exist x in cmd
def value(ws: List<&2, String>) -> List<&2, String>:
  match ws:
    case Con{+n, Con{+o, +t}}:
      +no = Text.elem(o, ["not", "NOT"])
      Text.pick.l(Lex.ps.sets(n, o), t, Text.pick.l(String.eq(n, "if") && (no || Text.elem(o, ["exist", "EXIST"])), Text.drop(t, Text.pick.n(no, 2n, 1n)), n <> o <> t))
    case other:
      other

# the words of the command that runs in the end
def unwrap(ps: Bool, ws: List<&2, String>) -> List<&2, String>:
  match ps:
    case False{}:
      unwrap.go(ws, At.Head{})
    case True{}:
      value(ws)

# ---------------------------------------------------------------------------
# One command

# the last part of the path s, reversed, in lower case
def base.go(s: String, cur: String) -> String:
  match s:
    case SNil{}:
      cur
    case SCon{+c, t}:
      base.go(t, Text.pick.s(Path.is_slash(c), "", SCon{Char.to_lower(c), cur}))

def base.exe(exe: Bool, r: String) -> String:
  match exe:
    case True{}:
      String.drop(r, 4n)
    case False{}:
      r

# s up to an @ that is not its first character
def base.version(+s: String, +c: Text.Cut) -> String:
  Text.pick.s(String.is_empty(Text.head(c)), s, Text.head(c))

def base.name(+r: String) -> String:
  +s = String.reverse(base.exe(String.starts_with(r, "exe."), r))
  base.version(s, Text.cut(s, 64))

# the name of a program: rm for /bin/rm, git for C:\...\git.exe, rimraf for rimraf@6
def base(name: String) -> String:
  base.name(base.go(name, ""))

# What a command does to the folder of the shell. full: to a full path. Back: cd -
type Go is Data:
  Go.No{}
  Go.To{full: Bool}
  Go.Push{full: Bool}
  Go.Pop{}
  Go.Back{}

def has_full(ws: List<&2, String>, acc: Bool) -> Bool:
  match ws:
    case Nil{}:
      acc
    case +w <> t:
      has_full(t, acc || Path.slash_head(w) || Text.head_is(w, 126) || Path.second_colon(w))

def go.k(back: Bool, full: Bool, g: Go) -> Go:
  match back g:
    case True{} Go.To{f}:
      Go.Back{}
    case False{} Go.To{f}:
      Go.To{full}
    case _ Go.Push{f}:
      Go.Push{full}
    case _ other:
      other

def go(argv: List<&2, String>) -> Go:
  match argv:
    case Nil{}:
      Go.No{}
    case name <> +args:
      go.k(Text.elem("-", args), has_full(args, False{}), Model.find(Go, [Model.Row{["cd", "chdir", "sl", "set-location"], Go.To{False{}}}, Model.Row{["pushd", "push-location"], Go.Push{False{}}}, Model.Row{["popd", "pop-location"], Go.Pop{}}], name, Go.No{}))

# the first of xs is where the shell goes
def cd.to(xs: List<&2, String>, none: T.Meaning, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match xs:
    case x <> t:
      Model.path(Model.AKind.ChangeDir{}, cwds, home, x)
    case Nil{}:
      none

def dirs(ps: Bool, args: List<&2, String>) -> List<&2, String>:
  match ps:
    case False{}:
      Model.ops_of(Model.parse("", [], args))
    case True{}:
      ModelPwsh.paths_of(ModelPwsh.parse(args))

def items_of(f: Model.Feed) -> List<&2, String>:
  match f:
    case Model.Feed{text, items, whole, made}:
      items

def text_of(f: Model.Feed) -> String:
  match f:
    case Model.Feed{text, items, whole, made}:
      text

def bash(+name: String, args: List<&2, String>, f: Model.Feed, cwds: List<&2, String>, home: String) -> T.Meaning:
  ModelFiles.prog.k(ModelFiles.prog(name), name, args, text_of(f), cwds, home)

def pwsh(c: ModelPwsh.Cm, +name: String, +args: List<&2, String>, +f: Model.Feed, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match c:
    case ModelPwsh.Cm.Other{}:
      bash(name, args, f, cwds, home)
    case k:
      ModelPwsh.run(k, name, ModelPwsh.parse(args), f, cwds, home)

def program(ps: Bool, +name: String, +args: List<&2, String>, +f: Model.Feed, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match ps:
    case False{}:
      bash(name, args, f, cwds, home)
    case True{}:
      pwsh(ModelPwsh.cmdlet(name), name, args, f, cwds, home)

def command.k(isgit: Bool, g: Go, +ps: Bool, +name: String, +args: List<&2, String>, f: Model.Feed, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match isgit g:
    case True{} _:
      ModelGit.git(args, cwds, home)
    case False{} Go.No{}:
      program(ps, name, args, f, cwds, home)
    case False{} Go.To{f}:
      cd.to(dirs(ps, args), Model.path(Model.AKind.ChangeDir{}, cwds, home, "~"), cwds, home)
    case False{} Go.Push{f}:
      cd.to(dirs(ps, args), Model.inert(), cwds, home)
    case False{} _:
      Model.inert()

# argv: unwrapped, with the name of its program in front
def command(+argv: List<&2, String>, +ps: Bool, f: Model.Feed, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match argv:
    case Nil{}:
      Model.nothing()
    case +name <> +args:
      command.k(String.eq(name, "git"), go(name <> args), ps, name, args, f, cwds, home)

def named(argv: List<&2, String>) -> List<&2, String>:
  match argv:
    case Nil{}:
      []
    case name <> args:
      base(name) <> args

# ---------------------------------------------------------------------------
# Redirects

def is_null(+p: String) -> Bool:
  String.starts_with(p, "/dev/") || Text.elem(Text.low(p), ["$null", "nul"])

def redir(r: T.Redir, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match r:
    case T.ToFile{+p}:
      Model.pick(is_null(p), Model.nothing(), Model.path(Model.AKind.Write{}, cwds, home, p))
    case T.FromFile{+p}:
      Model.pick(is_null(p), Model.nothing(), Model.path(Model.AKind.Read{}, cwds, home, p))

def redirs(rs: List<&2, T.Redir>, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match rs:
    case Nil{}:
      Model.nothing()
    case r <> t:
      Model.join(redir(r, cwds, home), redirs(t, cwds, home))

# ---------------------------------------------------------------------------
# What a command prints, for the next one after a |

type Out is Data:
  Out.Words{}     # its words
  Out.Same{}      # what it gets
  Out.Fewer{}     # some of the paths that it gets
  Out.Paths{}     # paths in the folders that it lists or searches

def outs() -> List<&2, Model.Row<Out>>:
  [Model.Row{["echo", "printf", "write-output", "write"], Out.Words{}},
   Model.Row{["", "cat", "tee", "tee-object", "foreach-object", "foreach", "%", "}", "done", "fi", "esac"], Out.Same{}},
   Model.Row{["where-object", "where", "?", "select-object", "select", "sort-object", "sort"], Out.Fewer{}}]

# A program that is not read prints what it likes. In PowerShell $x and -replace are no program.
def makes(m: T.Meaning) -> Bool:
  match m:
    case T.Unknown{w, xs}:
      True{}
    case T.Known{Con{T.RunScript{n}, t}}:
      True{}
    case _:
      False{}

def listed(xs: List<&2, T.Action>, acc: List<&2, String>) -> List<&2, String>:
  match xs:
    case Nil{}:
      List.reverse(&2, String, acc)
    case T.ListDir{p} <> t:
      listed(t, Path.show(p) <> acc)
    case T.ReadTree{p} <> t:
      listed(t, Path.show(p) <> acc)
    case a <> t:
      listed(t, acc)

def lists_all.k(ps: Bool, lists: Bool, args: List<&2, String>) -> Bool:
  match ps lists:
    case _ False{}:
      False{}
    case True{} True{}:
      ModelPwsh.lists_all(ModelPwsh.parse(args))
    case False{} True{}:
      ModelFiles.find.all(args)

def lists_all(+ps: Bool, name: String, args: List<&2, String>) -> Bool:
  lists_all.k(ps, Text.elem(name, Text.pick.l(ps, ["get-childitem", "gci", "ls", "dir"], ["find"])), args)

def prints.k(o: Out, f: Model.Feed, +ps: Bool, +name: String, +args: List<&2, String>, +m: T.Meaning) -> Model.Feed:
  match o f:
    case Out.Words{} Model.Feed{text, items, whole, made}:
      Model.Feed{Text.spaced(args), ModelPwsh.elements(args), False{}, made}
    case Out.Same{} g:
      g
    case Out.Fewer{} Model.Feed{text, items, whole, made}:
      Model.Feed{"", items, False{}, made}
    case Out.Paths{} Model.Feed{text, items, whole, made}:
      Model.Feed{"", Model.inside(listed(Meaning.actions(m), [])), lists_all(ps, name, args), made || (Bool.not(ps && Text.has_any(String.take(name, 1n), "$-@")) && makes(m))}

def prints(argv: List<&2, String>, f: Model.Feed, ps: Bool, m: T.Meaning) -> Model.Feed:
  match argv:
    case Nil{}:
      f
    case +name <> args:
      prints.k(Model.find(Out, outs(), name, Out.Paths{}), f, ps, name, args, m)

# what a program prints is no edit by hand
def printed.go(xs: List<&2, T.Action>, acc: List<&2, T.Action>) -> List<&2, T.Action>:
  match xs:
    case Nil{}:
      List.reverse(&2, T.Action, acc)
    case T.Write{p} <> t:
      printed.go(t, T.Print{p} <> acc)
    case a <> t:
      printed.go(t, a <> acc)

def printed(made: Bool, m: T.Meaning) -> T.Meaning:
  match made m:
    case True{} T.Known{xs}:
      T.Known{printed.go(xs, [])}
    case _ n:
      n

def is_made(f: Model.Feed) -> Bool:
  match f:
    case Model.Feed{text, items, whole, made}:
      made

def first(argv: List<&2, String>) -> String:
  match argv:
    case Nil{}:
      ""
    case n <> t:
      n

# what a command does, and what it prints
type Did is Data:
  Did{m: T.Meaning, out: Model.Feed}

def does.k(+argv: List<&2, String>, rs: List<&2, T.Redir>, +f: Model.Feed, ps: Bool, +m: T.Meaning, +cwds: List<&2, String>, +home: String) -> Did:
  +out = prints(argv, f, ps, m)
  Did{Model.join(printed(is_made(f) && Text.elem(first(argv), ["tee", "tee-object", "out-file"]), m), printed(is_made(out), redirs(rs, cwds, home))), out}

# argv: the words of the command that runs in the end
def does(+argv: List<&2, String>, rs: List<&2, T.Redir>, +f: Model.Feed, +ps: Bool, +cwds: List<&2, String>, +home: String) -> Did:
  does.k(argv, rs, f, ps, command(argv, ps, f, cwds, home), cwds, home)

def did(a: Did, b: Did) -> Did:
  match a b:
    case Did{m, f} Did{n, g}:
      Did{Model.join(m, n), g}

# the same command for each value of a loop
def does_all(ts: List<&2, Words.Turn>, acc: Did, +f: Model.Feed, +ps: Bool, +cwds: List<&2, String>, +home: String) -> Did:
  match ts:
    case Nil{}:
      acc
    case Words.Turn{ws, rs} <> r:
      does_all(r, did(acc, does(named(unwrap(ps, ws)), rs, f, ps, cwds, home)), f, ps, cwds, home)

# ---------------------------------------------------------------------------
# What a command runs: a text that a shell reads, or a command in its own words

type Runs is Data:
  Runs.Text{ps: Bool, text: String}
  Runs.Words{argv: List<&2, String>, doc: String}   # doc: its input

type How is Data:
  How.Shell{}
  How.Pwsh{}
  How.Cmd{}
  How.All{}       # all its words are the text
  How.First{}     # the first one is
  How.Xargs{}
  How.Find{}
  How.Fd{}
  How.Git{}
  How.Start{}
  How.No{}

def hows() -> List<&2, Model.Row<How>>:
  [Model.Row{["bash", "sh", "zsh", "dash", "ksh", "su", "script"], How.Shell{}},
   Model.Row{["powershell", "pwsh"], How.Pwsh{}},
   Model.Row{["cmd"], How.Cmd{}},
   Model.Row{["eval", "iex", "invoke-expression"], How.All{}},
   Model.Row{["trap"], How.First{}},
   Model.Row{["xargs"], How.Xargs{}},
   Model.Row{["find"], How.Find{}},
   Model.Row{["fd", "fdfind"], How.Fd{}},
   Model.Row{["git"], How.Git{}},
   Model.Row{["start-process", "saps"], How.Start{}}]

def some(none: Bool, r: Runs) -> List<&2, Runs>:
  match none:
    case True{}:
      []
    case False{}:
      [r]

def text(ps: Bool, +s: String) -> List<&2, Runs>:
  some(String.is_empty(s), Runs.Text{ps, s})

# the text after -c, or else what bash reads from its input when no script is named
def after_c(args: List<&2, String>, at: Bool, script: Bool, input: String) -> String:
  match args at:
    case Nil{} _:
      Text.pick.s(script, "", input)
    case w <> t True{}:
      w
    case +w <> t False{}:
      +dash = String.starts_with(w, "-")
      after_c(t, dash && Bool.not(String.starts_with(w, "--")) && Text.has_char(w, 'c'), script || Bool.not(dash), input)

# the words after the first one of keys, in lower case
def after_key(ws: List<&2, String>, hit: Bool, +keys: List<&2, String>) -> List<&2, String>:
  match ws hit:
    case t True{}:
      t
    case Nil{} False{}:
      []
    case w <> t False{}:
      after_key(t, Text.elem(Text.low(w), keys), keys)

# the text for powershell.exe: what follows -Command, or the first word that is no flag and
# no value of one. After -File comes a script. st: 0 at a flag, 1 at a value, 2 in the text
def pwsh_text.at(st: Nat, +w: String) -> Nat:
  match st:
    case 0n:
      Text.pick.n(Bool.not(String.starts_with(w, "-")) || String.starts_with("-file", w), 2n,
        Text.pick.n(String.starts_with(w, "-no") || String.starts_with("-command", w) || Text.elem(w, ["-sta", "-mta", "-login", "-l"]), 0n, 1n))
    case 1n:
      0n
    case n:
      n

def pwsh_text(ws: List<&2, String>, +st: Nat, +acc: List<&2, String>) -> List<&2, String>:
  match ws:
    case Nil{}:
      List.reverse(&2, String, acc)
    case +w <> t:
      +n = pwsh_text.at(st, Text.low(w))
      pwsh_text(t, n, Text.pick.l(Nat.is_eq(n, 2n), w <> acc, acc))

# In the words of a program that is not known, a delete, a shell or a language runs, with
# what follows it. What comes after a program that works somewhere else happens there.
type Meet is Data:
  Meet.No{}
  Meet.Runs{}
  Meet.Away{}

def meets.k(away: Bool, runs: Bool) -> Meet:
  match away runs:
    case True{} _:
      Meet.Away{}
    case False{} True{}:
      Meet.Runs{}
    case False{} False{}:
      Meet.No{}

def meets(w: String) -> Meet:
  +n = ModelFiles.language(base(w))
  meets.k(Text.elem(n, ModelFiles.away()), Text.elem(n, ["rm", "rimraf", "del-cli", "trash", "remove-item", "bash", "sh", "perl"]) || Text.elem(n, ModelFiles.languages()))

# some word is no flag
def operand(ws: List<&2, String>, acc: Bool) -> Bool:
  match ws:
    case Nil{}:
      acc
    case w <> t:
      operand(t, acc || Bool.not(String.starts_with(w, "-")))

def remote(ws: List<&2, String>, acc: Bool) -> Bool:
  match ws:
    case Nil{}:
      acc
    case w <> t:
      remote(t, acc || String.contains(w, "://"))

# rm -r behind parallel gets its paths from that
def tail.k(+n: String, +t: List<&2, String>, doc: String) -> List<&2, Runs>:
  some(remote(t, False{}), Runs.Words{n <> Text.pick.l(String.eq(base(n), "rm") && Bool.not(operand(t, False{})), List.append(&2, String, t, Model.or_hole([])), t), doc})

def tail(ws: List<&2, String>, m: Meet, doc: String) -> List<&2, Runs>:
  match ws m:
    case w <> t Meet.Runs{}:
      tail.k(w, t, doc)
    case w <> +t Meet.No{}:
      tail(t, meets(first(t)), doc)
    case _ _:
      []

def tails(p: ModelFiles.Prog, +args: List<&2, String>, doc: String) -> List<&2, Runs>:
  match p:
    case ModelFiles.Prog.Other{}:
      tail(args, meets(first(args)), doc)
    case ModelFiles.Prog.Npm{}:
      tail(args, meets(first(args)), doc)
    case _:
      []

# the words of Start-Process without its own flags
def dashes_off(ws: List<&2, String>) -> List<&2, String>:
  match ws:
    case Nil{}:
      []
    case +w <> t:
      Model.vals.k(Bool.not(String.starts_with(w, "-")) || Text.has_any(w, SCon{' ', SCon{Lex.comma(), ""}}), w, dashes_off(t))

# it joins the arguments to one text, which the program cuts at its spaces
def started(ws: List<&2, String>) -> List<&2, String>:
  match ws:
    case Nil{}:
      []
    case n <> t:
      n <> ModelFiles.some(String.split(Text.spaced(t), ' '))

def each_words(xs: List<&2, List<&2, String>>) -> List<&2, Runs>:
  match xs:
    case Nil{}:
      []
    case x <> t:
      Runs.Words{x, ""} <> each_words(t)

# what -I, -i or --replace of xargs names, "" when no such flag is there
def xargs.key(o: Model.Opts) -> String:
  match o:
    case Model.Opts{fl, vs, ops}:
      first(List.append(&2, String, Model.vals(vs, "I"), Text.pick.l(Text.has_char(fl, 'i'), ["{}"], [""])))

# args: the words of xargs. argv: the command at their end.
def xargs(argv: List<&2, String>, +args: List<&2, String>, f: Model.Feed) -> List<&2, Runs>:
  match argv f:
    case Nil{} _:
      []
    case +n <> +t Model.Feed{text, items, whole, made}:
      each_words(ModelFiles.run_on(n <> t, items, whole, xargs.key(Model.parse("IanPLdsE", [T.Arg{"--replace", "i"}, T.Arg{"--replace=", "I"}], List.take(&2, String, args, Nat.sub(List.length(&2, String, args), List.length(&2, String, n <> t)))))))

def or_input(+text: String, input: String) -> String:
  Text.pick.s(String.eq(text, "-"), input, text)

def runs.k(h: How, +ps: Bool, +name: String, +args: List<&2, String>, f: Model.Feed, unknown: Bool) -> List<&2, Runs>:
  match h unknown:
    case How.Shell{} _:
      text(False{}, after_c(args, False{}, False{}, text_of(f)))
    case How.Pwsh{} _:
      text(True{}, or_input(Text.spaced(pwsh_text(args, 0n, [])), text_of(f)))
    case How.Cmd{} _:
      text(True{}, Text.spaced(after_key(args, False{}, ["/c", "//c", "/k", "//k"])))
    case How.All{} _:
      text(ps, Text.spaced(args))
    case How.First{} _:
      text(ps, first(args))
    case How.Xargs{} _:
      xargs(unwrap.go(args, At.Opts{"IanPLdsE", 0n}), args, f)
    case How.Find{} _:
      each_words(ModelFiles.find.commands(args))
    case How.Fd{} _:
      each_words(ModelFiles.fd.commands(args, after_key(args, False{}, ["-x", "--exec", "--exec-batch"])))
    case How.Git{} _:
      text(ps, ModelGit.texts(args))
    case How.Start{} _:
      [Runs.Words{started(ModelPwsh.elements(dashes_off(args))), ""}]
    case How.No{} True{}:
      tails(ModelFiles.prog(name), args, text_of(f))
    case How.No{} False{}:
      []

def runs(argv: List<&2, String>, ps: Bool, f: Model.Feed, unknown: Bool) -> List<&2, Runs>:
  match argv:
    case Nil{}:
      []
    case +name <> args:
      runs.k(Model.find(How, hows(), name, How.No{}), ps, name, args, f, unknown)

def runs_all(ts: List<&2, Words.Turn>, +ps: Bool, +f: Model.Feed, +unknown: Bool) -> List<&2, Runs>:
  match ts:
    case Nil{}:
      []
    case Words.Turn{ws, rs} <> r:
      List.append(&2, Runs, runs(named(unwrap(ps, ws)), ps, f, unknown), runs_all(r, ps, f, unknown))

def cmds(rs: List<&2, Runs>, +deep: Bool, +ps: Bool, +env: List<&2, T.Arg>, +home: String) -> List<&2, Lex.Cmd>:
  match rs:
    case Nil{}:
      []
    case Runs.Text{p, text} <> t:
      List.append(&2, Lex.Cmd, Words.read(deep, p, env, home, text), cmds(t, deep, ps, env, home))
    case Runs.Words{argv, doc} <> t:
      Lex.Cmd{argv, [], Lex.Sep.Other{}, ps, False{}, doc, env} <> cmds(t, deep, ps, env, home)

# ---------------------------------------------------------------------------
# The folders. "" stands for one that is not known: a relative path has no place
# from there. After cd x && y, y runs in x alone. After cd x; y it can be that there is
# no x, and the shell is where it was; but not after cd x || exit, nor after set -e.
# A | belongs to the chain that it stands in.

def known(cwds: List<&2, String>) -> List<&2, String>:
  match cwds:
    case Nil{}:
      [""]
    case c <> t:
      c <> t

def add(seen: Bool, x: String, xs: List<&2, String>) -> List<&2, String>:
  match seen:
    case True{}:
      xs
    case False{}:
      x <> xs

# xs and then those of ys that are not there yet
def union(ys: List<&2, String>, +xs: List<&2, String>) -> List<&2, String>:
  match ys:
    case Nil{}:
      xs
    case +y <> t:
      union(t, List.append(&2, String, xs, add(Text.elem(y, xs), y, [])))

# c, or "" when it is too long to be followed for the length of a text
def here(+c: String) -> String:
  Text.pick.s(Nat.is_lt(String.length(c), 500n), c, "")

def few(many: Bool, xs: List<&2, String>) -> List<&2, String>:
  match many:
    case True{}:
      [first(xs), ""]
    case False{}:
      xs

# of more than 8 only the likeliest one is known
def both(+xs: List<&2, String>, ys: List<&2, String>) -> List<&2, String>:
  +zs = union(ys, xs)
  few(Nat.is_lt(8n, List.length(&2, String, zs)), zs)

def went(xs: List<&2, T.Action>, acc: List<&2, T.Path>) -> List<&2, T.Path>:
  match xs:
    case Nil{}:
      List.reverse(&2, T.Path, acc)
    case T.ChangeDir{p} <> t:
      went(t, p <> acc)
    case a <> t:
      went(t, acc)

# one of the folders xs is p or in it
def any_in(xs: List<&2, T.Path>, +p: T.Path, acc: Bool) -> Bool:
  match xs:
    case Nil{}:
      acc
    case x <> t:
      any_in(t, p, acc || Path.under(x, p))

# Those of cs that the shell can still be in after a cd from each of them to the path in
# ps (fewer after home_again). It cannot fail when it goes up, or to a folder above the one
# where the shell began (sure).
def stays(cs: List<&2, String>, ps: List<&2, T.Path>, +sure: List<&2, T.Path>, +home: String) -> List<&2, String>:
  match cs ps:
    case Con{+c, ct} Con{p, pt}:
      add(any_in(Model.or_nowhere(Path.norm(c, home, ".")) <> sure, p, False{}), c, stays(ct, pt, sure, home))
    case _ _:
      []

# one of the folders cs is p
def is_in(cs: List<&2, T.Path>, +p: T.Path, acc: Bool) -> Bool:
  match cs:
    case Nil{}:
      acc
    case c <> t:
      is_in(t, p, acc || Path.eq(c, p))

def among.k(b: Bool, p: T.Path, ps: List<&2, T.Path>) -> List<&2, T.Path>:
  match b:
    case True{}:
      p <> ps
    case False{}:
      ps

# those of ps that are one of the folders cs
def among(ps: List<&2, T.Path>, +cs: List<&2, T.Path>) -> List<&2, T.Path>:
  match ps:
    case Nil{}:
      []
    case +p <> t:
      among.k(is_in(cs, p, False{}), p, among(t, cs))

def home_again.k(back: Bool, ps: List<&2, T.Path>, start: List<&2, T.Path>) -> List<&2, T.Path>:
  match back:
    case False{}:
      ps
    case True{}:
      among(ps, start)

# A cd that leads back to where the shell began does so also when a cd before it failed,
# because that one is what it undoes.
def home_again(ps: List<&2, T.Path>, +start: List<&2, T.Path>) -> List<&2, T.Path>:
  match ps:
    case Nil{}:
      []
    case +p <> t:
      home_again.k(is_in(start, p, False{}), p <> t, start)

# those that are known
def certain(ps: List<&2, T.Path>) -> List<&2, T.Path>:
  match ps:
    case Nil{}:
      []
    case +p <> t:
      among.k(Bool.not(Path.is_nowhere(p)), p, certain(t))

# What the shell knows of folders. at: where it can be if every command of the && chain
# succeeds; other: if a cd in it fails. far, and hold for the chain: where it is if a cd to
# a full path failed. That is rare, so only a recursive delete counts there: nothing puts
# back what it takes. old: for cd -; stack: for popd. strict: set -e, a failure ends all.
type Dirs is Data:
  Dirs{at: List<&2, String>, other: List<&2, String>, far: List<&2, String>, hold: List<&2, String>, old: List<&2, String>, stack: List<&2, List<&2, String>>, strict: Bool}

# the chain is over
def merged(d: Dirs) -> Dirs:
  match d:
    case Dirs{+at, other, +far, hold, old, stack, strict}:
      Dirs{both(at, other), [], both(far, hold), [], old, stack, strict}

# after ||: something failed, so it was perhaps the cd
def failed(d: Dirs) -> Dirs:
  match d:
    case Dirs{+at, other, far, hold, old, stack, strict}:
      Dirs{both(at, both(other, hold)), [], far, [], old, stack, strict}

# the chain succeeded
def sure(d: Dirs) -> Dirs:
  match d:
    case Dirs{at, other, far, hold, old, stack, strict}:
      Dirs{at, [], far, [], old, stack, strict}

# the shell goes to the folders to (none: it is not known where), or it is still in those
# of stay; full: to a full path
def goes(to: List<&2, String>, full: Bool, stay: List<&2, String>, d: Dirs) -> Dirs:
  match to full stay d:
    case Nil{} _ _ Dirs{+at, other, far, hold, old, stack, strict}:
      Dirs{[""], both(at, other), far, hold, at, stack, strict}
    case Con{x, t} True{} Nil{} Dirs{at, other, far, hold, old, stack, strict}:
      Dirs{both(x <> t, []), other, [], hold, at, stack, strict}
    case Con{x, t} True{} Con{y, u} Dirs{at, other, far, hold, old, stack, strict}:
      Dirs{both(x <> t, []), other, far, both(y <> u, hold), at, stack, strict}
    case Con{x, t} False{} ys Dirs{at, other, far, hold, old, stack, strict}:
      Dirs{both(x <> t, []), both(ys, other), far, hold, at, stack, strict}

# the folders that are left when a cd fails
def left(d: Dirs, ps: List<&2, T.Path>, +start: List<&2, T.Path>, +home: String) -> List<&2, String>:
  match d:
    case Dirs{at, other, far, hold, old, stack, True{}}:
      []
    case Dirs{at, other, far, hold, old, stack, False{}}:
      stays(at, ps, start, home)

def pushed(d: Dirs) -> Dirs:
  match d:
    case Dirs{+at, other, far, hold, old, stack, strict}:
      Dirs{at, other, far, hold, old, at <> stack, strict}

# popd without a pushd fails
def pop(d: Dirs) -> Dirs:
  match d:
    case Dirs{at, other, far, hold, old, Nil{}, strict}:
      Dirs{at, other, far, hold, old, [], strict}
    case Dirs{at, other, far, hold, old, Con{x, t}, strict}:
      goes(x, False{}, [], Dirs{at, other, far, hold, old, t, strict})

def back(d: Dirs) -> Dirs:
  match d:
    case Dirs{at, other, far, hold, +old, stack, strict}:
      goes(old, False{}, [], Dirs{at, other, far, hold, old, stack, strict})

def stricter(d: Dirs, sets: Bool) -> Dirs:
  match d:
    case Dirs{at, other, far, hold, old, stack, strict}:
      Dirs{at, other, far, hold, old, stack, strict || sets}

def shown(ps: List<&2, T.Path>) -> List<&2, String>:
  match ps:
    case Nil{}:
      []
    case p <> t:
      here(Path.show(p)) <> shown(t)

# after a command that goes to ps; sets: it is set -e, or a failure of this one ends all
def after(g: Go, +d: Dirs, +ps: List<&2, T.Path>, sets: Bool, +start: List<&2, T.Path>, +home: String) -> Dirs:
  match g:
    case Go.No{}:
      stricter(d, sets)
    case Go.To{full}:
      goes(shown(ps), full, left(stricter(d, sets), ps, start, home), d)
    case Go.Push{full}:
      goes(shown(ps), full, left(stricter(d, sets), ps, start, home), pushed(d))
    case Go.Pop{}:
      pop(d)
    case Go.Back{}:
      back(d)

# ---------------------------------------------------------------------------
# What is open. The folders from before a subshell come back at its ); feed: what comes
# through the | then, for the commands that a command runs. d of a block: where the shell is
# when && { or || { or then does not run; at the } or fi both ways meet, or only this one when
# the block ends the shell. Body: of a function, which is read where it stands; the folders
# come back at its }. Each: a { of PowerShell or a while read, with what comes through the |
# into it, and item, what Lex.item stands for there. keeps: that is what comes out of it.

type Frame is Data:
  Frame.Paren{d: Dirs}
  Frame.Inner{d: Dirs, feed: Model.Feed}
  Frame.Block{d: Dirs}
  Frame.Body{d: Dirs}
  Frame.Each{feed: Model.Feed, item: String, keeps: Bool}

def frame(f: Model.Feed, keeps: Bool) -> Frame:
  match f:
    case Model.Feed{text, Nil{}, whole, made}:
      Frame.Each{Model.Feed{text, [], whole, made}, SCon{Path.hole(), ""}, keeps}
    case Model.Feed{text, Con{+x, Nil{}}, whole, made}:
      Frame.Each{Model.Feed{text, [x], whole, made}, x, keeps}
    case Model.Feed{text, +xs, whole, made}:
      Frame.Each{Model.Feed{text, xs, whole, made}, Lex.group(xs), keeps}

# the innermost Each
def inside(fs: List<&2, Frame>) -> Frame:
  match fs:
    case Nil{}:
      frame(Model.no_feed(), False{})
    case Con{Frame.Each{f, item, keeps}, t}:
      Frame.Each{f, item, False{}}
    case x <> t:
      inside(t)

def fed(x: Frame) -> Model.Feed:
  match x:
    case Frame.Each{f, item, keeps}:
      f
    case _:
      Model.no_feed()

def item_of(x: Frame) -> String:
  match x:
    case Frame.Each{f, item, keeps}:
      item
    case _:
      SCon{Path.hole(), ""}

# rest: the commands to come. left: how much text may still be read again, for the texts that
# commands run and for loops. m: what those so far do (Model.onto). frames: what is open,
# the last first. feed: what the last command prints.
type Run is Data:
  Run{rest: List<&2, Lex.Cmd>, left: Nat, m: T.Meaning, d: Dirs, frames: List<&2, Frame>, feed: Model.Feed}

def second(argv: List<&2, String>) -> String:
  match argv:
    case Nil{}:
      ""
    case n <> t:
      first(t)

def is_go(g: Go) -> Bool:
  match g:
    case Go.No{}:
      False{}
    case _:
      True{}

# set -e, alone or among other letters, $ErrorActionPreference = 'Stop', or a cd with
# -ErrorAction Stop
def is_strict.k(ps: Bool, asks: Bool, +argv: List<&2, String>) -> Bool:
  match ps asks:
    case False{} _:
      String.eq(first(argv), "set") && String.starts_with(second(argv), "-") && Text.has_char(second(argv), 'e')
    case True{} False{}:
      False{}
    case True{} True{}:
      +s = Text.low(Text.spaced(argv))
      String.eq(s, "$erroractionpreference = write-output stop") || String.contains(s, "-erroraction stop") || String.contains(s, "-ea stop")

def is_strict(ps: Bool, +argv: List<&2, String>, moves: Bool) -> Bool:
  is_strict.k(ps, moves || String.eq(Text.low(first(argv)), "$erroractionpreference"), argv)

# where a command stands
type In is Data:
  In{d: Dirs, frames: List<&2, Frame>, feed: Model.Feed}

# body: a { follows, as in name() {
def in.close(fs: List<&2, Frame>, body: Bool, d: Dirs, f: Model.Feed) -> In:
  match fs body:
    case Con{Frame.Paren{was}, t} False{}:
      In{was, t, f}
    case Con{Frame.Paren{+was}, t} True{}:
      In{was, Frame.Body{was} <> t, Model.no_feed()}
    case gs _:
      In{merged(d), gs, f}

# where the shell is if no cd failed
def likeliest(d: Dirs) -> Dirs:
  match d:
    case Dirs{at, other, far, hold, old, stack, strict}:
      Dirs{[first(at)], [], [], [], old, stack, strict}

# a { of PowerShell. f: what comes through the | before it
def in.begin(b: Lex.Block, +d: Dirs, +fs: List<&2, Frame>, +f: Model.Feed) -> In:
  match b:
    case Lex.Block.Each{}:
      In{d, frame(f, False{}) <> fs, f}
    case Lex.Block.Keeps{}:
      In{d, frame(f, True{}) <> fs, f}
    case Lex.Block.Plain{}:
      +x = inside(fs)
      In{d, x <> fs, fed(x)}
    case Lex.Block.Sure{}:
      +x = inside(fs)
      In{likeliest(d), x <> Frame.Block{d} <> fs, fed(x)}

def pick.feed(b: Bool, x: Model.Feed, y: Model.Feed) -> Model.Feed:
  match b:
    case True{}:
      x
    case False{}:
      y

# after the commands that a command runs. What they left open goes too.
def in.leave(fs: List<&2, Frame>, d: Dirs, f: Model.Feed) -> In:
  match fs:
    case Nil{}:
      In{d, [], f}
    case Frame.Inner{was, feed} <> t:
      In{was, t, feed}
    case x <> t:
      in.leave(t, d, f)

# after ||. ends: the command ends the shell, the function or the turn of a loop, so what
# follows runs only if it did not. block: it is {
def in.or(ends: Bool, block: Bool, +d: Dirs, fs: List<&2, Frame>) -> In:
  match ends block:
    case True{} _:
      In{sure(d), fs, Model.no_feed()}
    case False{} True{}:
      In{failed(d), Frame.Block{sure(d)} <> fs, Model.no_feed()}
    case False{} False{}:
      In{failed(d), fs, Model.no_feed()}

def in.and(block: Bool, +d: Dirs, fs: List<&2, Frame>, f: Model.Feed) -> In:
  match block:
    case True{}:
      In{sure(d), Frame.Block{merged(d)} <> fs, f}
    case False{}:
      In{d, fs, f}

def join_dirs(a: Dirs, b: Dirs) -> Dirs:
  match a b:
    case Dirs{at, other, far, hold, old, stack, strict} Dirs{+bt, bo, bf, bh, _, _, _}:
      Dirs{both(at, both(bt, bo)), [], both(far, both(bf, bh)), [], old, stack, strict}

# f: what the block prints
def in.end(fs: List<&2, Frame>, d: Dirs, f: Model.Feed) -> In:
  match fs:
    case Con{Frame.Each{g, item, keeps}, Con{Frame.Block{was}, t}}:
      In{join_dirs(was, d), t, pick.feed(keeps, g, f)}
    case Con{Frame.Each{g, item, keeps}, t}:
      In{d, t, pick.feed(keeps, g, f)}
    case gs:
      In{d, gs, f}

# At else the shell is where it was when the condition failed. At elif it is there, or where
# the block before it ended, and the then after it opens a block again.
def in.else(fs: List<&2, Frame>, elif: Bool, +d: Dirs) -> In:
  match fs elif:
    case Con{Frame.Block{+was}, t} True{}:
      In{join_dirs(was, d), t, Model.no_feed()}
    case Con{Frame.Block{+was}, t} False{}:
      In{was, Frame.Block{join_dirs(was, d)} <> t, Model.no_feed()}
    case gs _:
      In{merged(d), gs, Model.no_feed()}

def in.other(w: String, +d: Dirs, fs: List<&2, Frame>, f: Model.Feed) -> In:
  match w:
    case "then":
      in.and(True{}, d, fs, Model.no_feed())
    case "else":
      in.else(fs, False{}, d)
    case "elif":
      in.else(fs, True{}, d)
    case _:
      In{merged(d), fs, f}


# w: the first word of the command as it is written, "" in PowerShell. end: it is the end of a
# block, which hands on what the block prints, or there is no command
def in(x: Lex.Sep, +w: String, end: Bool, +d: Dirs, +fs: List<&2, Frame>, +f: Model.Feed) -> In:
  match x:
    case Lex.Sep.And{}:
      in.and(String.eq(w, "{"), d, fs, Model.no_feed())
    case Lex.Sep.Pipe{}:
      in.and(String.eq(w, "{"), d, fs, f)
    case Lex.Sep.Or{}:
      in.or(Text.elem(w, ["exit", "return", "continue", "break"]), String.eq(w, "{"), d, fs)
    case Lex.Sep.Open{}:
      In{sure(d), Frame.Paren{d} <> fs, Model.no_feed()}
    case Lex.Sep.Close{}:
      in.close(fs, String.eq(w, "{"), d, f)
    case Lex.Sep.Begin{b}:
      in.begin(b, merged(d), fs, f)
    case Lex.Sep.End{}:
      in.end(fs, merged(d), f)
    case Lex.Sep.Enter{}:
      In{sure(d), Frame.Inner{d, f} <> fs, Model.no_feed()}
    case Lex.Sep.Leave{}:
      in.leave(fs, d, f)
    case Lex.Sep.Other{}:
      in.other(w, d, fs, pick.feed(end, f, fed(inside(fs))))

# ends: the command ends the shell. shut: it is } or fi
def out(fs: List<&2, Frame>, ends: Bool, shut: Bool, +d: Dirs, f: Model.Feed) -> In:
  match fs ends shut:
    case Con{Frame.Block{was}, t} True{} _:
      In{Dirs{[], [], [], [], [], [], False{}}, Frame.Block{was} <> t, f}
    case Con{Frame.Block{was}, t} False{} True{}:
      In{join_dirs(was, d), t, f}
    case Con{Frame.Body{was}, t} _ True{}:
      In{was, t, f}
    case gs _ _:
      In{d, gs, f}

# begins: it is a while read, which gets f. ends: it is done
def loops(i: In, begins: Bool, ends: Bool, f: Model.Feed) -> In:
  match i begins ends:
    case In{d, fs, g} True{} _:
      In{d, frame(f, False{}) <> fs, g}
    case In{d, Con{Frame.Each{h, item, keeps}, t}, g} False{} True{}:
      In{d, t, g}
    case j _ _:
      j

# after || and && it is not sure that a command runs, but the first one of a block does
def is_sure(x: Lex.Sep, block: Bool) -> Bool:
  match x:
    case Lex.Sep.And{}:
      block
    case Lex.Sep.Pipe{}:
      block
    case Lex.Sep.Or{}:
      block
    case _:
      True{}

def at_of(d: Dirs) -> List<&2, String>:
  match d:
    case Dirs{at, other, far, hold, old, stack, strict}:
      at

def has_tree(xs: List<&2, T.Action>, acc: Bool) -> Bool:
  match xs:
    case Nil{}:
      acc
    case T.DeleteTree{p} <> t:
      has_tree(t, True{})
    case a <> t:
      has_tree(t, acc)

def meaning_of(o: Did) -> T.Meaning:
  match o:
    case Did{m, out}:
      m

# m: what the command does in the folders at. A recursive delete can be in far too.
def wider(tree: Bool, d: Dirs, m: T.Meaning, ts: List<&2, Words.Turn>, f: Model.Feed, ps: Bool, home: String) -> T.Meaning:
  match tree d:
    case True{} Dirs{+at, other, Con{x, t}, hold, old, stack, strict}:
      meaning_of(does_all(ts, Did{Model.nothing(), Model.no_feed()}, f, ps, both(at, x <> t), home))
    case _ _:
      m

# the input of a command: its own heredoc, or what comes through the |
def input(own: Bool, doc: String, f: Model.Feed) -> Model.Feed:
  match own:
    case True{}:
      Model.Feed{doc, [], False{}, False{}}
    case False{}:
      f

def bare(sep: Lex.Sep) -> Lex.Cmd:
  Lex.Cmd{[], [], sep, False{}, False{}, "", []}

# the commands cs before t. here: the shell runs them itself (eval), and not another one
def before(cs: List<&2, Lex.Cmd>, here: Bool, t: List<&2, Lex.Cmd>) -> List<&2, Lex.Cmd>:
  match cs here:
    case Nil{} _:
      t
    case Con{c, r} True{}:
      List.reverse.go(&2, Lex.Cmd, List.reverse(&2, Lex.Cmd, c <> r), t)
    case Con{c, r} False{}:
      bare(Lex.Sep.Enter{}) <> List.reverse.go(&2, Lex.Cmd, List.reverse(&2, Lex.Cmd, c <> r), bare(Lex.Sep.Leave{}) <> t)

# the condition is turned round: if ! cd x; then
def negated(+ws: List<&2, String>) -> Bool:
  String.eq(first(ws), "!") || String.eq(second(ws), "!")

def turned(no: Bool, d: Dirs) -> Dirs:
  match no:
    case True{}:
      merged(d)
    case False{}:
      d

def next(i: In, rest: List<&2, Lex.Cmd>, left: Nat, m: T.Meaning) -> Run:
  match i:
    case In{d, fs, f}:
      Run{rest, left, m, d, fs, f}

# how much text in rs is read again
def cost(rs: List<&2, Runs>, acc: Nat) -> Nat:
  match rs:
    case Nil{}:
      acc
    case Runs.Text{ps, text} <> t:
      cost(t, Nat.add(Nat.add(String.length(text), 300n), acc))
    case Runs.Words{argv, doc} <> t:
      cost(t, acc)

# the commands inner, and those of rs, before rest
def step.runs(i: In, +rs: List<&2, Runs>, here: Bool, +ps: Bool, +env: List<&2, T.Arg>, inner: List<&2, Lex.Cmd>, rest: List<&2, Lex.Cmd>, +left: Nat, m: T.Meaning, +home: String) -> Run:
  +price = cost(rs, 0n)
  next(i, before(List.append(&2, Lex.Cmd, inner, cmds(rs, Nat.is_lt(left, price), ps, env, home)), here, rest), Nat.sub(left, price), m)

def step.fin(o: Did, +ws: List<&2, String>, +argv: List<&2, String>, +ts: List<&2, Words.Turn>, +x: Lex.Sep, +ps: Bool, +env: List<&2, T.Arg>, inner: List<&2, Lex.Cmd>, rest: List<&2, Lex.Cmd>, left: Nat, +d: Dirs, fs: List<&2, Frame>, +f: Model.Feed, acc: T.Meaning, +start: List<&2, T.Path>, +home: String) -> Run:
  match o:
    case Did{+m, print}:
      +xs = Meaning.actions(m)
      +w = first(ws)
      +n = first(argv)
      +g = go(argv)
      step.runs(loops(out(fs, Text.elem(n, ["exit", "return"]) && is_sure(x, String.eq(w, "{")), Bool.not(ps) && Text.elem(w, ["}", "fi"]), turned(negated(ws), after(g, d, home_again(went(xs, []), start), is_strict(ps, ws, is_go(g)), start, home)), print), Bool.not(ps) && String.eq(w, "while") && String.eq(n, "read"), Bool.not(ps) && String.eq(w, "done"), Model.Feed{"", items_of(f), False{}, False{}}),
        runs_all(ts, ps, f, Meaning.is_unknown(m)), Text.elem(n, ["eval", "iex", "invoke-expression"]), ps, env, inner, rest, left,
        Model.onto(wider(has_tree(xs, False{}), d, m, ts, f, ps, home), acc), home)

def step.go(i: In, +ws: List<&2, String>, +argv: List<&2, String>, +ts: List<&2, Words.Turn>, x: Lex.Sep, +ps: Bool, +doc: String, env: List<&2, T.Arg>, inner: List<&2, Lex.Cmd>, rest: List<&2, Lex.Cmd>, left: Nat, acc: T.Meaning, start: List<&2, T.Path>, +home: String) -> Run:
  match i:
    case In{+d, fs, g}:
      +f = input(Bool.not(String.is_empty(doc)), doc, g)
      step.fin(does_all(ts, Did{Model.nothing(), Model.no_feed()}, f, ps, at_of(d), home), ws, argv, ts, x, ps, env, inner, rest, left, d, fs, f, acc, start, home)

def has_files(rs: List<&2, T.Redir>) -> Bool:
  match rs:
    case Nil{}:
      False{}
    case r <> t:
      True{}

# argv: of the first turn. A cd goes to the first folder.
def one_cd(g: Go, ts: List<&2, Words.Turn>) -> List<&2, Words.Turn>:
  match g ts:
    case Go.No{} us:
      us
    case _ Con{t, r}:
      [t]
    case _ us:
      us

def step.turns(ts: List<&2, Words.Turn>, i: In, x: Lex.Sep, +ps: Bool, doc: String, env: List<&2, T.Arg>, inner: List<&2, Lex.Cmd>, rest: List<&2, Lex.Cmd>, left: Nat, acc: T.Meaning, start: List<&2, T.Path>, home: String) -> Run:
  match ts:
    case Nil{}:
      next(i, rest, left, acc)
    case Words.Turn{+ws, +rs} <> r:
      +argv = named(unwrap(ps, ws))
      step.go(i, ws, argv, one_cd(go(argv), Words.Turn{ws, rs} <> r), x, ps, doc, env, inner, rest, left, acc, start, home)

def step.read(w: Words.Read, i: In, x: Lex.Sep, ps: Bool, doc: String, env: List<&2, T.Arg>, rest: List<&2, Lex.Cmd>, left: Nat, acc: T.Meaning, start: List<&2, T.Path>, home: String) -> Run:
  match w:
    case Words.Read{turns, inner, cost}:
      step.turns(turns, i, x, ps, doc, env, inner, rest, Nat.sub(left, cost), acc, start, home)

def frames_of(i: In) -> List<&2, Frame>:
  match i:
    case In{d, fs, f}:
      fs

def step.in(+i: In, ws: List<&2, String>, rs: List<&2, T.Redir>, x: Lex.Sep, +ps: Bool, doc: String, +env: List<&2, T.Arg>, rest: List<&2, Lex.Cmd>, +left: Nat, acc: T.Meaning, start: List<&2, T.Path>, +home: String) -> Run:
  step.read(Words.all(ws, rs, left, ps, env, home, item_of(inside(frames_of(i)))), i, x, ps, doc, env, rest, left, acc, start, home)

def step(c: Lex.Cmd, rest: List<&2, Lex.Cmd>, left: Nat, acc: T.Meaning, d: Dirs, fs: List<&2, Frame>, f: Model.Feed, start: List<&2, T.Path>, home: String) -> Run:
  match c:
    case Lex.Cmd{+ws, +rs, +x, +ps, takes, doc, env}:
      +w = first(ws)
      step.in(in(x, Text.pick.s(ps, "", w), Text.elem(w, ["", "}", "done", "fi", "esac"]) && Bool.not(List.is_empty(&2, String, ws) && has_files(rs)), d, fs, f), ws, rs, x, ps, doc, env, rest, left, acc, start, home)

# steps: how many commands are read at most. A text can call itself without an end.
def run.go(steps: Nat, r: Run, +start: List<&2, T.Path>, +home: String) -> T.Meaning:
  match steps r:
    case _ Run{Nil{}, left, m, d, fs, f}:
      Model.turn(m)
    case 0n Run{c <> t, left, m, d, fs, f}:
      Model.turn(Model.onto(Model.unknown("it runs itself again and again"), m))
    case 1n+n Run{c <> t, left, m, d, fs, f}:
      run.go(n, step(c, t, left, m, d, fs, f, start, home), start, home)

def is_ps(sh: T.Shell) -> Bool:
  match sh:
    case T.Bash{}:
      False{}
    case T.Pwsh{}:
      True{}

def same(a: Maybe<&2, T.Path>, b: Maybe<&2, T.Path>) -> Bool:
  match a b:
    case Some{p} Some{q}:
      Path.eq(p, q)
    case _ _:
      False{}

def only(b: Bool, xs: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match b:
    case True{}:
      xs
    case False{}:
      []

# The top of the repository is only known when that is the project: below it there can be
# another one. asks: the text asks for it
def places.top(asks: Bool, +c: String, root: String, +home: String) -> List<&2, T.Arg>:
  match asks:
    case True{}:
      only(same(Path.norm(c, home, "."), Path.norm(root, home, ".")), [T.Arg{Lex.top(), c}])
    case False{}:
      []

# What the shell can ask for as long as it is in the folder c where it began.
def places(ps: Bool, cwds: List<&2, String>, root: String, home: String, text: String) -> List<&2, T.Arg>:
  match cwds:
    case Con{+c, Nil{}}:
      only(Bool.not(String.is_empty(c)), List.append(&2, T.Arg, only(Bool.not(ps), [T.Arg{"PWD", c}, T.Arg{"pwd", c}]), places.top(String.contains(text, Lex.top()), c, root, home)))
    case _:
      []

# what the text does; cwds: the folders that the shell can be in (known). sure: no cd fails
def shell(sh: T.Shell, sure: Bool, +cwds: List<&2, String>, root: String, +home: String, +text: String) -> T.Meaning:
  +ps = is_ps(sh)
  +size = Nat.add(Nat.mul(String.length(text), 8n), 300000n)
  run.go(size, Run{Words.read(False{}, ps, places(ps, cwds, root, home, text), home, text), size, Model.nothing(), Dirs{cwds, [], [], [], [], [], sure}, [], Model.no_feed()}, certain(Model.resolve(cwds, home, ".")), home)
