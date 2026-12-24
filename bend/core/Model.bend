# bend-guard: what the readers of the commands share: meanings, tables of names, paths,
# moves, and the flags of a command.

import Base
import ./Types.bend as T
import ./Path.bend as Path
import ./Text.bend as Text

# ---------------------------------------------------------------------------
# Meanings

def nothing() -> T.Meaning:
  T.Known{[]}

def inert() -> T.Meaning:
  T.Known{[T.Inert{}]}

def unknown(why: String) -> T.Meaning:
  T.Unknown{why, []}

# x and then y (a loop, unlike List.append: there can be thousands)
def both(x: List<&2, T.Action>, y: List<&2, T.Action>) -> List<&2, T.Action>:
  List.reverse.go(&2, T.Action, List.reverse(&2, T.Action, x), y)

# Both happen. With one part that is not understood the whole is not, but the
# actions of every part are kept.
def join(a: T.Meaning, b: T.Meaning) -> T.Meaning:
  match a b:
    case T.Known{x} T.Known{y}:
      T.Known{both(x, y)}
    case T.Known{x} T.Unknown{w, y}:
      T.Unknown{w, both(x, y)}
    case T.Unknown{w, x} T.Known{y}:
      T.Unknown{w, both(x, y)}
    case T.Unknown{w, x} T.Unknown{v, y}:
      T.Unknown{w, both(x, y)}

def join_all(ms: List<&2, T.Meaning>) -> T.Meaning:
  match ms:
    case Nil{}:
      nothing()
    case m <> t:
      join(m, join_all(t))

# The same for a loop over words or commands, of which there can be thousands: m comes
# after acc, whose actions are reversed until the turn at the end.
def onto(m: T.Meaning, acc: T.Meaning) -> T.Meaning:
  match m acc:
    case T.Known{x} T.Known{y}:
      T.Known{List.reverse.go(&2, T.Action, x, y)}
    case T.Known{x} T.Unknown{w, y}:
      T.Unknown{w, List.reverse.go(&2, T.Action, x, y)}
    case T.Unknown{w, x} T.Known{y}:
      T.Unknown{w, List.reverse.go(&2, T.Action, x, y)}
    case T.Unknown{w, x} T.Unknown{v, y}:
      T.Unknown{v, List.reverse.go(&2, T.Action, x, y)}

def turn(acc: T.Meaning) -> T.Meaning:
  match acc:
    case T.Known{x}:
      T.Known{List.reverse(&2, T.Action, x)}
    case T.Unknown{w, x}:
      T.Unknown{w, List.reverse(&2, T.Action, x)}

def pick(b: Bool, x: T.Meaning, y: T.Meaning) -> T.Meaning:
  match b:
    case True{}:
      x
    case False{}:
      y

# ---------------------------------------------------------------------------
# Tables from names to values of some type A. (A match on many names would cost the
# checker of Bend gigabytes of memory; a table is a loop over data.)

type Row<-A: Data> is Data:
  Row{names: List<&2, String>, val: A}

def find.go(-A: Data, xs: List<&2, Row<A>>, hit: Bool, v: A, +name: String, other: A) -> A:
  match xs hit:
    case _ True{}:
      v
    case Nil{} False{}:
      other
    case Row{ns, w} <> t False{}:
      find.go(A, t, Text.elem(name, ns), w, name, other)

# the value of the first row that has the name, or other
def find(-A: Data, xs: List<&2, Row<A>>, +name: String, +other: A) -> A:
  find.go(A, xs, False{}, other, name, other)

# ---------------------------------------------------------------------------
# What comes through a | or from a heredoc. text: "" when it is not known. items: the
# paths in it. whole: these are all files below a folder. made: a program that is not
# read here prints it.

type Feed is Data:
  Feed{text: String, items: List<&2, String>, whole: Bool, made: Bool}

def no_feed() -> Feed:
  Feed{"", [], False{}, False{}}

# ---------------------------------------------------------------------------
# Actions from paths

type AKind is Data:
  AKind.Read{}
  AKind.ReadTree{}
  AKind.ListDir{}
  AKind.Write{}
  AKind.WriteTree{}
  AKind.Delete{}
  AKind.DeleteTree{}
  AKind.MoveFrom{}
  AKind.MakeDir{}
  AKind.ChangeDir{}

def all_in.k(star: Bool, d: String, h: String, rest: List<&2, String>) -> T.Path:
  match star:
    case True{}:
      T.Path{d, List.reverse(&2, String, rest)}
    case False{}:
      T.Path{d, List.reverse(&2, String, h <> rest)}

def all_in.rev(d: String, rev: List<&2, String>) -> T.Path:
  match rev:
    case Nil{}:
      T.Path{d, []}
    case +h <> t:
      all_in.k(String.eq(h, "*"), d, h, t)

# To delete or move x/* with everything below is to do it to x.
def all_in(p: T.Path) -> T.Path:
  match p:
    case T.Path{d, xs}:
      all_in.rev(d, List.reverse(&2, String, xs))

# It can be known what is deleted, but not where.
def act.del(no: Bool, p: T.Path) -> T.Action:
  match no:
    case True{}:
      T.HiddenDelete{}
    case False{}:
      T.DeleteTree{all_in(p)}

def act(k: AKind, +p: T.Path) -> T.Action:
  match k:
    case AKind.Read{}:
      T.Read{p}
    case AKind.ReadTree{}:
      T.ReadTree{p}
    case AKind.ListDir{}:
      T.ListDir{p}
    case AKind.Write{}:
      T.Write{p}
    case AKind.WriteTree{}:
      T.WriteTree{p}
    case AKind.Delete{}:
      T.Delete{p}
    case AKind.DeleteTree{}:
      act.del(Path.is_nowhere(p), p)
    case AKind.MoveFrom{}:
      T.MoveFrom{all_in(p)}
    case AKind.MakeDir{}:
      T.MakeDir{p}
    case AKind.ChangeDir{}:
      T.ChangeDir{p}

def acts(ps: List<&2, T.Path>, +k: AKind) -> List<&2, T.Action>:
  match ps:
    case Nil{}:
      []
    case p <> t:
      act(k, p) <> acts(t, k)

def kind(b: Bool, yes: AKind, no: AKind) -> AKind:
  match b:
    case True{}:
      yes
    case False{}:
      no

# ---------------------------------------------------------------------------
# Paths, read from each folder that the shell can be in

def or_nowhere(m: Maybe<&2, T.Path>) -> T.Path:
  match m:
    case Some{p}:
      p
    case None{}:
      Path.nowhere()

# raw from each folder, in their order
def resolve(cwds: List<&2, String>, +home: String, +raw: String) -> List<&2, T.Path>:
  match cwds:
    case Nil{}:
      []
    case c <> t:
      or_nowhere(Path.norm(c, home, raw)) <> resolve(t, home, raw)

# kind k on raw, once for each folder
def path(+k: AKind, +cwds: List<&2, String>, +home: String, +raw: String) -> T.Meaning:
  T.Known{acts(resolve(cwds, home, raw), k)}

def paths.go(raws: List<&2, String>, +k: AKind, +cwds: List<&2, String>, +home: String, acc: T.Meaning) -> T.Meaning:
  match raws:
    case Nil{}:
      turn(acc)
    case r <> t:
      paths.go(t, k, cwds, home, onto(path(k, cwds, home, r), acc))

def paths(raws: List<&2, String>, +k: AKind, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  paths.go(raws, k, cwds, home, nothing())

# kind k on each of raws, or on the folder of the shell when there is none
def paths_or_here(raws: List<&2, String>, +k: AKind, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match raws:
    case Nil{}:
      path(k, cwds, home, ".")
    case r <> t:
      paths(r <> t, k, cwds, home)

# xs, or one word that is not known
def or_hole(xs: List<&2, String>) -> List<&2, String>:
  match xs:
    case Nil{}:
      [SCon{Path.hole(), ""}]
    case x <> t:
      x <> t

# xs, or the folder of the shell
def or_dot(xs: List<&2, String>) -> List<&2, String>:
  match xs:
    case Nil{}:
      ["."]
    case x <> t:
      x <> t

# something in each of xs that is not named
def inside.go(xs: List<&2, String>, acc: List<&2, String>) -> List<&2, String>:
  match xs:
    case Nil{}:
      List.reverse(&2, String, acc)
    case x <> t:
      inside.go(t, (x ++ SCon{'/', SCon{Path.hole(), ""}}) <> acc)

def inside(xs: List<&2, String>) -> List<&2, String>:
  inside.go(xs, [])

# ---------------------------------------------------------------------------
# Moves and copies. The target can be a folder that is there, and then each source
# gets its own name in it; or it is the new name.

def name.k(no: Bool, p: T.Path) -> List<&2, String>:
  match no:
    case True{}:
      [SCon{Path.hole(), ""}]
    case False{}:
      Path.last(p)

# s goes into the folder d
def into.one(+s: T.Path, d: T.Path) -> T.Action:
  match d:
    case T.Path{dd, ds}:
      T.WriteTree{T.Path{dd, List.append(&2, String, ds, name.k(Path.is_nowhere(s), s))}}

# each source with the target as it is from the same folder
def into(ss: List<&2, T.Path>, ds: List<&2, T.Path>) -> List<&2, T.Action>:
  match ss ds:
    case s <> st d <> dt:
      into.one(s, d) <> into(st, dt)
    case _ _:
      []

def into.all(srcs: List<&2, String>, +cwds: List<&2, String>, +home: String, +ds: List<&2, T.Path>, acc: T.Meaning) -> T.Meaning:
  match srcs:
    case Nil{}:
      turn(acc)
    case s <> t:
      into.all(t, cwds, home, ds, onto(T.Known{into(resolve(cwds, home, s), ds)}, acc))

# what is written when srcs go to dst
def put(srcs: List<&2, String>, +dst: String, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  join(into.all(srcs, cwds, home, resolve(cwds, home, dst), nothing()), path(AKind.Write{}, cwds, home, dst))

# rev: the sources and then the target, reversed. k: what happens to the sources.
def move.rev(rev: List<&2, String>, +k: AKind, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match rev:
    case Nil{}:
      nothing()
    case dst <> +srcs:
      join(paths(srcs, k, cwds, home), put(srcs, dst, cwds, home))

def move(ops: List<&2, String>, +k: AKind, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  move.rev(List.reverse(&2, String, ops), k, cwds, home)

# ---------------------------------------------------------------------------
# Flags. A command is read with val, its short flags that have a value (-n 5, -n5,
# -rn5), and with long, its long flags that count, each with the character that it
# counts as: "--recursive", or "--lines=" for one with a value (--lines=5 or
# --lines 5). Every other flag is taken for one without a value.

# flags: a character for each flag. vals: the values, each with the character of
# its flag. ops: the other words. All in order.
type Opts is Data:
  Opts{flags: String, vals: List<&2, T.Arg>, ops: List<&2, String>}

# a word of short flags: fl the flags, vc the one with a value ("" when there is
# none), vb the rest of the word after it, reversed
type Grp is Data:
  Grp{fl: String, vc: String, vb: String}

def grp.k(free: Bool, isv: Bool, +c: Char, fl: String, vc: String, vb: String) -> Grp:
  match free isv:
    case False{} _:
      Grp{fl, vc, SCon{c, vb}}
    case True{} True{}:
      Grp{SCon{c, fl}, SCon{c, ""}, vb}
    case True{} False{}:
      Grp{SCon{c, fl}, vc, vb}

def grp.go(cs: String, +val: String, g: Grp) -> Grp:
  match cs g:
    case SNil{} _:
      g
    case SCon{+c, t} Grp{fl, +vc, vb}:
      grp.go(t, val, grp.k(String.is_empty(vc), Text.has_char(val, c), c, fl, vc, vb))

# what a long flag is: not listed, a flag, a flag with its value, or a flag whose
# value is the next word
type Long is Data:
  Long.No{}
  Long.Flag{c: String}
  Long.Val{c: String, v: String}
  Long.Want{c: String}

def long.k(same: Bool, pre: Bool, want: Bool, +c: String, v: String, was: Long) -> Long:
  match same pre want:
    case True{} _ _:
      Long.Flag{c}
    case False{} True{} _:
      Long.Val{c, v}
    case False{} False{} True{}:
      Long.Want{c}
    case False{} False{} False{}:
      was

# "--color" listed wins over "--color="
def long.find(xs: List<&2, T.Arg>, +w: String, was: Long) -> Long:
  match xs was:
    case _ Long.Flag{c}:
      Long.Flag{c}
    case Nil{} l:
      l
    case T.Arg{+k, +c} <> t l:
      long.find(t, w, long.k(String.eq(k, w), String.ends_with(k, "=") && String.starts_with(w, k), String.eq(k, w ++ "="), c, String.drop(w, String.length(k)), l))

# want: the flag that waits for its value, "" for none. dd: after --. The rest as
# in Opts, reversed.
type St is Data:
  St{want: String, dd: Bool, fl: String, vs: List<&2, T.Arg>, ops: List<&2, String>}

def st.grp.k(novc: Bool, novb: Bool, gfl: String, vc: String, vb: String, fl: String, vs: List<&2, T.Arg>, ops: List<&2, String>) -> St:
  match novc novb:
    case True{} _:
      St{"", False{}, gfl ++ fl, vs, ops}
    case False{} True{}:
      St{vc, False{}, gfl ++ fl, vs, ops}
    case False{} False{}:
      St{"", False{}, gfl ++ fl, T.Arg{vc, String.reverse(vb)} <> vs, ops}

def st.grp(g: Grp, fl: String, vs: List<&2, T.Arg>, ops: List<&2, String>) -> St:
  match g:
    case Grp{gfl, +vc, +vb}:
      st.grp.k(String.is_empty(vc), String.is_empty(vb), gfl, vc, vb, fl, vs, ops)

def st.long(l: Long, fl: String, vs: List<&2, T.Arg>, ops: List<&2, String>) -> St:
  match l:
    case Long.No{}:
      St{"", False{}, fl, vs, ops}
    case Long.Flag{c}:
      St{"", False{}, c ++ fl, vs, ops}
    case Long.Val{+c, v}:
      St{"", False{}, c ++ fl, T.Arg{c, v} <> vs, ops}
    case Long.Want{+c}:
      St{c, False{}, c ++ fl, vs, ops}

# w is not a value, and no -- came before it. A single - is standard input.
def st.word(isdd: Bool, islong: Bool, isdash: Bool, +w: String, val: String, long: List<&2, T.Arg>, fl: String, vs: List<&2, T.Arg>, ops: List<&2, String>) -> St:
  match isdd islong isdash:
    case True{} _ _:
      St{"", True{}, fl, vs, ops}
    case False{} True{} _:
      st.long(long.find(long, w, Long.No{}), fl, vs, ops)
    case False{} False{} True{}:
      st.grp(grp.go(String.drop(w, 1n), val, Grp{"", "", ""}), fl, vs, ops)
    case False{} False{} False{}:
      St{"", False{}, fl, vs, w <> ops}

def st.k(free: Bool, dd: Bool, +w: String, want: String, val: String, long: List<&2, T.Arg>, fl: String, vs: List<&2, T.Arg>, ops: List<&2, String>) -> St:
  match free dd:
    case False{} d:
      St{"", d, fl, T.Arg{want, w} <> vs, ops}
    case True{} True{}:
      St{"", True{}, fl, vs, w <> ops}
    case True{} False{}:
      st.word(String.eq(w, "--"), String.starts_with(w, "--"), String.starts_with(w, "-"), w, val, long, fl, vs, ops)

def parse.go(ws: List<&2, String>, +val: String, +long: List<&2, T.Arg>, st: St) -> Opts:
  match ws st:
    case Nil{} St{want, dd, fl, vs, ops}:
      Opts{fl, List.reverse(&2, T.Arg, vs), List.reverse(&2, String, ops)}
    case +w <> t St{+want, dd, fl, vs, ops}:
      parse.go(t, val, long, st.k(String.is_empty(want), dd, w, want, val, long, fl, vs, ops))

# long flags with a value, each of which counts as c
def valued(names: List<&2, String>, +c: String) -> List<&2, T.Arg>:
  match names:
    case Nil{}:
      []
    case n <> t:
      T.Arg{n ++ "=", c} <> valued(t, c)

# git, rm and their like take the start of a long flag for the flag. The first row that
# fits counts.
def full.one(xs: List<&2, T.Arg>, hit: Bool, k: String, +w: String) -> String:
  match xs hit:
    case _ True{}:
      k
    case Nil{} False{}:
      w
    case T.Arg{+n, c} <> t False{}:
      full.one(t, String.starts_with(n, w), n, w)

def full.k(long: Bool, +w: String, xs: List<&2, T.Arg>) -> String:
  match long:
    case True{}:
      full.one(xs, False{}, w, w)
    case False{}:
      w

def full(ws: List<&2, String>, +xs: List<&2, T.Arg>, acc: List<&2, String>) -> List<&2, String>:
  match ws:
    case Nil{}:
      List.reverse(&2, String, acc)
    case +w <> t:
      full(t, xs, full.k(String.starts_with(w, "--") && Bool.not(String.eq(w, "--")), w, xs) <> acc)

# the words ws after the name of a command
def parse(val: String, long: List<&2, T.Arg>, ws: List<&2, String>) -> Opts:
  parse.go(ws, val, long, St{"", False{}, "", [], []})

def vals.k(hit: Bool, v: String, rest: List<&2, String>) -> List<&2, String>:
  match hit:
    case True{}:
      v <> rest
    case False{}:
      rest

# the values of the flags that count as a character of cs. - is a stream, not a file.
def vals(xs: List<&2, T.Arg>, +cs: String) -> List<&2, String>:
  match xs:
    case Nil{}:
      []
    case T.Arg{k, +v} <> t:
      vals.k(String.contains(cs, k) && Bool.not(String.eq(v, "-")), v, vals(t, cs))

def ops_of(o: Opts) -> List<&2, String>:
  match o:
    case Opts{fl, vs, ops}:
      ops
