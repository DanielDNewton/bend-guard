# bend-guard: what git does to the files of the project and to its branches. A path
# and a commit look the same in its words; each is taken for a path, because a
# commit that has the name of a protected path is rare.

import Base
import ./Types.bend as T
import ./Path.bend as Path
import ./Text.bend as Text
import ./Model.bend as Model

type Git is Data:
  Git.Names{}               # tells names, states and commits
  Git.Files{}               # tells the names of files
  Git.Content{}             # shows the content of the paths that it is given
  Git.Log{}                 # the same with -p, -L and their like, else names
  Git.Ref{}
  Git.Stash{}
  Git.Config{}
  Git.Add{}
  Git.Grep{}
  Git.Push{}
  Git.Checkout{}
  Git.Restore{}
  Git.Switch{}
  Git.Reset{}
  Git.Clean{}
  Git.Rm{}
  Git.Mv{}
  Git.Apply{}
  Git.Other{}

def commands() -> List<&2, Model.Row<Git>>:
  [Model.Row{["status", "rev-list", "reflog", "shortlog", "describe", "merge-base", "name-rev", "for-each-ref", "show-ref", "rev-parse", "remote", "ls-remote", "ls-tree", "check-ignore", "cherry", "count-objects", "hash-object", "symbolic-ref", "var", "version", "help", "--version"], Git.Names{}},
   Model.Row{["ls-files"], Git.Files{}},
   Model.Row{["diff", "show", "blame", "annotate", "cat-file"], Git.Content{}},
   Model.Row{["log"], Git.Log{}},
   Model.Row{["commit", "branch", "tag", "fetch", "notes", "gc"], Git.Ref{}},
   Model.Row{["stash", "worktree"], Git.Stash{}},
   Model.Row{["config"], Git.Config{}},
   Model.Row{["add", "stage"], Git.Add{}},
   Model.Row{["grep"], Git.Grep{}},
   Model.Row{["push", "send-pack"], Git.Push{}},
   Model.Row{["checkout"], Git.Checkout{}},
   Model.Row{["restore"], Git.Restore{}},
   Model.Row{["switch"], Git.Switch{}},
   Model.Row{["reset"], Git.Reset{}},
   Model.Row{["clean"], Git.Clean{}},
   Model.Row{["rm"], Git.Rm{}},
   Model.Row{["mv"], Git.Mv{}},
   Model.Row{["apply"], Git.Apply{}}]

def ref() -> T.Meaning:
  T.Known{[T.GitRef{}]}

def reads() -> T.Meaning:
  T.Known{[T.GitRead{}]}

# ---------------------------------------------------------------------------
# <commit>:<path>. git reads the path from the top of the repository, which is one
# of the folders above the shell's, or that folder itself.

def after_colon(s: String) -> Maybe<&2, String>:
  match s:
    case SNil{}:
      None{}
    case SCon{Chr{58}, t}:
      Some{t}
    case SCon{c, t}:
      after_colon(t)

def is_drive(s: String) -> Bool:
  match s:
    case SCon{c, SCon{d, t}}:
      Text.is_char(d, 58) && Path.slash_head(t)
    case _:
      False{}

def in_commit.k(plain: Bool, s: String) -> Maybe<&2, String>:
  match plain:
    case True{}:
      None{}
    case False{}:
      after_colon(s)

# the path in <commit>:<path>, or in :/<path>; None for a plain path. dashes: the command
# has a --, and only paths come after that.
def in_commit(+s: String, dashes: Bool) -> Maybe<&2, String>:
  in_commit.k(is_drive(s) || (dashes && Bool.not(Text.head_is(s, 58))), s)

def above.go(rest: List<&2, String>, +d: String, +seen: List<&2, String>, +rel: String) -> List<&2, T.Action>:
  match rest:
    case Nil{}:
      [T.ReadTree{Path.child(T.Path{d, List.reverse(&2, String, seen)}, rel)}]
    case h <> t:
      T.ReadTree{Path.child(T.Path{d, List.reverse(&2, String, seen)}, rel)} <> above.go(t, d, h <> seen, rel)

def above(m: Maybe<&2, T.Path>, rel: String) -> List<&2, T.Action>:
  match m:
    case Some{T.Path{d, xs}}:
      above.go(xs, d, [], rel)
    case None{}:
      []

def above.all(cwds: List<&2, String>, +home: String, +rel: String) -> List<&2, T.Action>:
  match cwds:
    case Nil{}:
      []
    case c <> t:
      List.append(&2, T.Action, above(Path.norm(c, home, "."), rel), above.all(t, home, rel))

def content.one(m: Maybe<&2, String>, +raw: String, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match m:
    case Some{rel}:
      T.Known{above.all(cwds, home, rel)}
    case None{}:
      Model.path(Model.AKind.ReadTree{}, cwds, home, raw)

def content(ops: List<&2, String>, +dashes: Bool, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match ops:
    case Nil{}:
      Model.nothing()
    case +o <> t:
      Model.join(content.one(in_commit(o, dashes), o, cwds, home), content(t, dashes, cwds, home))


# what git diff and its like show, and the file that --output= gives
def shows(o: Model.Opts, dashes: Bool, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, ops}:
      Model.join_all([reads(), content(ops, dashes, cwds, home), Model.paths(Model.vals(vs, "o"), Model.AKind.Write{}, cwds, home)])

# the paths in the values <lines>:<path> of -L
def traced(vs: List<&2, String>) -> List<&2, String>:
  match vs:
    case Nil{}:
      []
    case v <> t:
      Text.tail(Text.cut(v, 58)) <> traced(t)

def log(o: Model.Opts, dashes: Bool, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{+fl, +vs, ops}:
      Model.join(shows(Model.Opts{"", vs, Text.pick.l(Text.has_any(fl, "pucU"), ops, [])}, dashes, cwds, home), Model.paths(traced(Model.vals(vs, "L")), Model.AKind.ReadTree{}, cwds, home))

# ---------------------------------------------------------------------------
# push

def plus_off(+r: String) -> String:
  Text.pick.s(String.starts_with(r, "+"), String.drop(r, 1n), r)

def dest.k(m: Maybe<&2, String>, all: String) -> String:
  match m:
    case Some{d}:
      d
    case None{}:
      all

# the branch that a refspec writes: b of a:b, or the name itself, without refs/heads/
def dest(+r: String) -> String:
  +b = plus_off(r)
  +d = dest.k(after_colon(b), b)
  Text.pick.s(String.starts_with(d, "refs/heads/"), String.drop(d, 11n), Text.pick.s(String.starts_with(d, "heads/"), String.drop(d, 6n), d))

# the name of one branch: HEAD, @ and patterns stand for others, and a hole for any
def visible(+d: String) -> Bool:
  Bool.not(String.is_empty(d) || Text.elem(Text.low(d), ["head", "@"]) || Text.has_char(d, '*') || Text.has_char(d, Path.hole()))

def dests(rs: List<&2, String>) -> List<&2, String>:
  match rs:
    case Nil{}:
      []
    case r <> t:
      dest(r) <> dests(t)

def all_visible(ds: List<&2, String>) -> Bool:
  match ds:
    case Nil{}:
      True{}
    case d <> t:
      visible(d) && all_visible(t)

# +branch is forced
def forced(rs: List<&2, String>) -> Bool:
  match rs:
    case Nil{}:
      False{}
    case +r <> t:
      String.starts_with(r, "+") || forced(t)

def pushes(ps: List<&2, T.Path>, +force: Bool, +refs: List<&2, String>, +blind: Bool) -> List<&2, T.Action>:
  match ps:
    case Nil{}:
      []
    case p <> t:
      T.GitPush{p, force, refs, blind} <> pushes(t, force, refs, blind)

# rs: the refspecs; without one, --tags pushes tags only. unhooked: git's hook does not see
# the push
def push.k(+fl: String, +rs: List<&2, String>, unhooked: Bool, ps: List<&2, T.Path>) -> T.Meaning:
  +ds = dests(rs)
  T.Known{pushes(ps, Text.has_any(fl, "fm") || forced(rs), ds, (unhooked || Text.has_any(fl, "x")) && ((List.is_empty(&2, String, rs) && Bool.not(Text.has_char(fl, 't'))) || Bool.not(all_visible(ds)) || Text.has_any(fl, "am")))}

def push(o: Model.Opts, unhooked: Bool, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, ops}:
      push.k(fl, Text.drop(ops, 1n), unhooked, Model.resolve(cwds, home, "."))

def push_longs() -> List<&2, T.Arg>:
  [T.Arg{"--force", "f"}, T.Arg{"--force-with-lease", "f"}, T.Arg{"--force-with-lease=", "f"}, T.Arg{"--force-if-includes", "f"}, T.Arg{"--mirror", "m"}, T.Arg{"--no-verify", "x"}, T.Arg{"--all", "a"}, T.Arg{"--branches", "a"}, T.Arg{"--tags", "t"}, T.Arg{"--push-option=", "o"}, T.Arg{"--receive-pack=", "o"}, T.Arg{"--exec=", "o"}]

# ---------------------------------------------------------------------------
# The commands that change files. With another commit, any file can change, and
# which ones is not told. So a path that such a command names counts as itself: git
# restore specs changes specs, and git restore . does not say what it changes.

def another() -> T.Meaning:
  Model.unknown("git changes the files that differ in another commit")

def named(ops: List<&2, String>, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  Model.join(another(), Model.paths(ops, Model.AKind.Write{}, cwds, home))

# a new branch from here changes no file; one from another commit can
def new_branch(ops: List<&2, String>) -> T.Meaning:
  match ops:
    case Nil{}:
      ref()
    case _:
      Model.join(ref(), another())

# checkout with a new branch, or with words that can be a branch or paths
def checkout(o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, +ops}:
      Model.pick(Text.has_any(fl, "bB"), new_branch(ops), named(ops, cwds, home))

# --staged alone changes the index only
def restore(o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{+fl, vs, ops}:
      Model.pick(Text.has_any(fl, "S") && Bool.not(Text.has_any(fl, "W")), ref(), named(ops, cwds, home))

def switch(o: Model.Opts) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, ops}:
      Model.pick(Text.has_any(fl, "cC"), new_branch(ops), another())

# stash push can name the paths that it changes
def stash(ops: List<&2, String>, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match ops:
    case +a <> +t:
      Model.pick(Text.elem(a, ["list", "show"]), reads(), named(Text.pick.l(String.eq(a, "push"), t, []), cwds, home))
    case Nil{}:
      another()

def config_longs() -> List<&2, T.Arg>:
  [T.Arg{"--get", "l"}, T.Arg{"--get-all", "l"}, T.Arg{"--get-regexp", "l"}, T.Arg{"--get-urlmatch", "l"}, T.Arg{"--list", "l"}, T.Arg{"--unset", "u"}, T.Arg{"--unset-all", "u"}, T.Arg{"--global", "g"}, T.Arg{"--file=", "f"}, T.Arg{"--type=", "t"}, T.Arg{"--default=", "t"}]

# git config <name> tells a setting, git config <name> <value> writes it
def config.writes(ops: List<&2, String>, unset: Bool) -> Bool:
  match ops:
    case Con{+a, Con{b, t}}:
      Bool.not(Text.elem(a, ["get", "list"]))
    case _:
      unset

def config.file(given: List<&2, String>, global: Bool) -> List<&2, String>:
  match given:
    case Nil{}:
      [Text.pick.s(global, "~/.gitconfig", ".git/config")]
    case f <> t:
      f <> t

def config(o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{+fl, vs, ops}:
      Model.pick(Bool.not(Text.has_any(fl, "l")) && config.writes(ops, Text.has_any(fl, "u")), Model.paths(config.file(Model.vals(vs, "f"), Text.has_any(fl, "g")), Model.AKind.Write{}, cwds, home), reads())

def reset(o: Model.Opts) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, ops}:
      Model.pick(Text.has_any(fl, "h"), another(), ref())

def clean.dir(here: Bool, o: String) -> List<&2, String>:
  match here:
    case True{}:
      Model.inside([o])
    case False{}:
      [o]

# clean takes what git does not know below a path. It takes whole folders only with -d, and
# which ones of the folder of the shell is not told.
def clean.dirs(ops: List<&2, String>) -> List<&2, String>:
  match ops:
    case Nil{}:
      []
    case +o <> t:
      List.append(&2, String, clean.dir(Text.elem(o, [".", "./", ":/", "*"]), o), clean.dirs(t))

def clean(o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{+fl, vs, +ops}:
      Model.pick(Text.has_any(fl, "n"), reads(), Model.pick(Text.has_any(fl, "d"), Model.paths(clean.dirs(Model.or_dot(ops)), Model.AKind.DeleteTree{}, cwds, home), Model.paths(Model.inside(Model.or_dot(ops)), Model.AKind.Delete{}, cwds, home)))

def rm.k(cached: Bool, rec: Bool, ops: List<&2, String>, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match cached:
    case True{}:
      ref()
    case False{}:
      Model.paths(ops, Model.kind(rec, Model.AKind.DeleteTree{}, Model.AKind.Delete{}), cwds, home)

def rm(o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{+fl, vs, ops}:
      rm.k(Text.has_any(fl, "c"), Text.has_any(fl, "r"), ops, cwds, home)

def grep(o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, ops}:
      Model.join(reads(), Model.paths_or_here(Text.drop(ops, Text.pick.n(Text.has_any(fl, "ef"), 0n, 1n)), Model.AKind.ReadTree{}, cwds, home))

# ---------------------------------------------------------------------------

def run.k(g: Git, +name: String, +args: List<&2, String>, unhooked: Bool, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match g:
    case Git.Names{}:
      reads()
    case Git.Files{}:
      Model.join(reads(), Model.paths_or_here(Model.ops_of(Model.parse("xX", [], args)), Model.AKind.ListDir{}, cwds, home))
    case Git.Content{}:
      shows(Model.parse("nLSGU", [T.Arg{"--output=", "o"}], args), Text.elem("--", args), cwds, home)
    case Git.Log{}:
      log(Model.parse("nLSGU", [T.Arg{"--output=", "o"}, T.Arg{"--patch", "p"}, T.Arg{"--patch-with-stat", "p"}, T.Arg{"--cc", "c"}, T.Arg{"--unified=", "u"}, T.Arg{"--word-diff", "p"}, T.Arg{"--word-diff=", "p"}], args), Text.elem("--", args), cwds, home)
    case Git.Ref{}:
      ref()
    case Git.Stash{}:
      stash(Model.ops_of(Model.parse("m", [T.Arg{"--message=", "m"}], args)), cwds, home)
    case Git.Config{}:
      config(Model.parse("ft", config_longs(), args), cwds, home)
    case Git.Add{}:
      Model.join(ref(), Model.paths(Model.ops_of(Model.parse("", [], args)), Model.AKind.ReadTree{}, cwds, home))
    case Git.Grep{}:
      grep(Model.parse("eABCmf", Model.valued(["--max-depth", "--threads"], "C"), args), cwds, home)
    case Git.Push{}:
      push(Model.parse("o", push_longs(), Model.full(args, push_longs(), [])), unhooked || String.eq(name, "send-pack"), cwds, home)
    case Git.Checkout{}:
      checkout(Model.parse("bB", [T.Arg{"--orphan=", "b"}], args), cwds, home)
    case Git.Restore{}:
      restore(Model.parse("s", [T.Arg{"--staged", "S"}, T.Arg{"--worktree", "W"}, T.Arg{"--source=", "s"}], args), cwds, home)
    case Git.Switch{}:
      switch(Model.parse("cC", [T.Arg{"--create=", "c"}, T.Arg{"--force-create=", "c"}, T.Arg{"--orphan=", "c"}], args))
    case Git.Reset{}:
      reset(Model.parse("", [T.Arg{"--hard", "h"}, T.Arg{"--merge", "h"}, T.Arg{"--keep", "h"}], args))
    case Git.Clean{}:
      clean(Model.parse("e", [T.Arg{"--dry-run", "n"}, T.Arg{"--exclude=", "e"}], args), cwds, home)
    case Git.Rm{}:
      rm(Model.parse("", [T.Arg{"--cached", "c"}], args), cwds, home)
    case Git.Mv{}:
      Model.move(Model.ops_of(Model.parse("", [], args)), Model.AKind.MoveFrom{}, cwds, home)
    case Git.Apply{}:
      Model.join(Model.paths(Model.ops_of(Model.parse("p", [], args)), Model.AKind.Read{}, cwds, home), Model.unknown("git changes the files that the patch names"))
    case Git.Other{}:
      Model.unknown("git " ++ name ++ " is not known")

def run(+name: String, args: List<&2, String>, unhooked: Bool, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  run.k(Model.find(Git, commands(), name, Git.Other{}), name, args, unhooked, cwds, home)

# ---------------------------------------------------------------------------
# The texts that git hands to a shell: rebase --exec <text>, submodule foreach <words>,
# bisect run <words>

# after a word: "" before the text, "1" when the next word is it, "*" when all that follow are
def texts.at(at: String, +w: String) -> String:
  match at:
    case "*":
      "*"
    case _:
      Text.pick.s(Text.elem(w, ["-x", "--exec"]), "1", Text.pick.s(Text.elem(w, ["foreach", "run"]), "*", ""))

def texts.go(ws: List<&2, String>, +at: String, +acc: List<&2, String>) -> List<&2, String>:
  match ws:
    case Nil{}:
      List.reverse(&2, String, acc)
    case +w <> t:
      texts.go(t, texts.at(at, w), Text.pick.l(String.is_empty(at), acc, w <> acc))

def texts.k(some: Bool, ws: List<&2, String>) -> List<&2, String>:
  match some:
    case True{}:
      texts.go(ws, "", [])
    case False{}:
      []

def texts(+args: List<&2, String>) -> String:
  Text.spaced(texts.k(Text.elem("rebase", args) || Text.elem("submodule", args) || Text.elem("bisect", args), args))

# ---------------------------------------------------------------------------
# The words before the command. -C moves to another folder, and -c can take the
# hooks away for this one call.

# what the word w is: "C" or "c" or "v" (another flag) when its value comes next, "-"
# for a flag without a value, "" for the command
def top.kind(+w: String) -> String:
  Text.pick.s(String.eq(w, "-C"), "C", Text.pick.s(String.eq(w, "-c"), "c", Text.pick.s(Text.elem(w, ["--git-dir", "--work-tree", "--namespace", "--config-env"]), "v", Text.pick.s(String.starts_with(w, "-") && Bool.not(String.eq(w, "--version")), "-", ""))))

def show_all(ps: List<&2, T.Path>) -> List<&2, String>:
  match ps:
    case Nil{}:
      []
    case p <> t:
      Path.show(p) <> show_all(t)

# done: the command was seen. want: the flag that waits for its value. rest: the
# command and its words, reversed.
type Top is Data:
  Top{done: Bool, want: String, unhooked: Bool, cwds: List<&2, String>, rest: List<&2, String>}

def top.word(k: String, w: String, unhooked: Bool, cwds: List<&2, String>) -> Top:
  match k:
    case "":
      Top{True{}, "", unhooked, cwds, [w]}
    case "-":
      Top{False{}, "", unhooked || String.starts_with(Text.low(w), "-ccore.hookspath"), cwds, []}
    case other:
      Top{False{}, other, unhooked, cwds, []}

def top.value(want: String, +w: String, unhooked: Bool, +cwds: List<&2, String>, +home: String) -> Top:
  match want:
    case "C":
      Top{False{}, "", unhooked, show_all(Model.resolve(cwds, home, w)), []}
    case "c":
      Top{False{}, "", unhooked || String.starts_with(Text.low(w), "core.hookspath"), cwds, []}
    case _:
      Top{False{}, "", unhooked, cwds, []}

def top.step(done: Bool, free: Bool, +w: String, want: String, unhooked: Bool, +cwds: List<&2, String>, rest: List<&2, String>, +home: String) -> Top:
  match done free:
    case True{} _:
      Top{True{}, "", unhooked, cwds, w <> rest}
    case False{} True{}:
      top.word(top.kind(w), w, unhooked, cwds)
    case False{} False{}:
      top.value(want, w, unhooked, cwds, home)

def top.run(ws: List<&2, String>, unhooked: Bool, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match ws:
    case Nil{}:
      reads()
    case name <> args:
      run(name, args, unhooked, cwds, home)

def top.go(ws: List<&2, String>, st: Top, +home: String) -> T.Meaning:
  match ws st:
    case Nil{} Top{done, want, unhooked, cwds, rest}:
      top.run(List.reverse(&2, String, rest), unhooked, cwds, home)
    case w <> t Top{done, +want, unhooked, cwds, rest}:
      top.go(t, top.step(done, String.is_empty(want), w, want, unhooked, cwds, rest, home), home)

# git with the words ws
def git(ws: List<&2, String>, cwds: List<&2, String>, home: String) -> T.Meaning:
  top.go(ws, Top{False{}, "", False{}, cwds, []}, home)
