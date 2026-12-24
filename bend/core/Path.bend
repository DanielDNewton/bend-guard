# bend-guard: paths. Path.norm reads the text of a path into one form; under,
# overlaps and eq compare paths, child makes the path of a rule. Laws: laws/path.

import Base
import ./Types.bend as T

# ---------------------------------------------------------------------------
# Equality and order

# Parts are compared by the codes of their characters as Nat: the laws of
# equality are then short inductions over Nat.is_eq.
def Seg.code(c: Char) -> Nat:
  match c:
    case Chr{x}:
      U32.to_nat(x)

def Seg.eq(a: String, b: String) -> Bool:
  match a b:
    case SNil{} SNil{}:
      True{}
    case SNil{} SCon{y, bt}:
      False{}
    case SCon{x, at} SNil{}:
      False{}
    case SCon{x, at} SCon{y, bt}:
      Bool.and(Nat.is_eq(Seg.code(x), Seg.code(y)), Seg.eq(at, bt))

def eq.segs(xs: List<&2, String>, ys: List<&2, String>) -> Bool:
  match xs ys:
    case Nil{} Nil{}:
      True{}
    case Nil{} y <> yt:
      False{}
    case x <> xt Nil{}:
      False{}
    case x <> xt y <> yt:
      Bool.and(Seg.eq(x, y), eq.segs(xt, yt))

def eq(a: T.Path, b: T.Path) -> Bool:
  match a b:
    case T.Path{ad, axs} T.Path{bd, bxs}:
      Bool.and(Seg.eq(ad, bd), eq.segs(axs, bxs))

# xs is a prefix of ys
def prefix(xs: List<&2, String>, ys: List<&2, String>) -> Bool:
  match xs ys:
    case Nil{} _:
      True{}
    case x <> xt Nil{}:
      False{}
    case x <> xt y <> yt:
      Bool.and(Seg.eq(x, y), prefix(xt, yt))

# p is root or in it
def under(p: T.Path, root: T.Path) -> Bool:
  match p root:
    case T.Path{pd, pxs} T.Path{rd, rxs}:
      Bool.and(Seg.eq(rd, pd), prefix(rxs, pxs))

def overlaps(+p: T.Path, +q: T.Path) -> Bool:
  Bool.or(under(p, q), under(q, p))

# a place that is not known: no path of a drive is under it, nor it under one
def nowhere() -> T.Path:
  T.Path{"?", []}

# the last part, [] for the top of a drive
def last.go(xs: List<&2, String>, was: List<&2, String>) -> List<&2, String>:
  match xs:
    case Nil{}:
      was
    case x <> t:
      last.go(t, [x])

def last(p: T.Path) -> List<&2, String>:
  match p:
    case T.Path{d, xs}:
      last.go(xs, [])

def is_nowhere(p: T.Path) -> Bool:
  match p:
    case T.Path{d, xs}:
      Seg.eq(d, "?")

def show.drive(d: String) -> String:
  match d:
    case SNil{}:
      ""
    case other:
      other ++ ":"

def show(p: T.Path) -> String:
  match p:
    case T.Path{d, xs}:
      show.drive(d) ++ "/" ++ String.join(xs, "/")

# ---------------------------------------------------------------------------
# The parts of a path

# The loops below take with them whether the text begins with a character that they
# look for. (A match on a character that then goes on to use it compiles to a lot
# of code.)

def is_slash(c: Char) -> Bool:
  match c:
    case Chr{47}:
      True{}
    case Chr{92}:
      True{}
    case _:
      False{}

def is_end(c: Char) -> Bool:
  match c:
    case Chr{46}:
      True{}
    case Chr{32}:
      True{}
    case _:
      False{}

def is_colon(c: Char) -> Bool:
  match c:
    case Chr{58}:
      True{}
    case _:
      False{}

def slash_head(s: String) -> Bool:
  match s:
    case SNil{}:
      False{}
    case SCon{c, t}:
      is_slash(c)

def end_head(s: String) -> Bool:
  match s:
    case SNil{}:
      False{}
    case SCon{c, t}:
      is_end(c)

def colon_head(s: String) -> Bool:
  match s:
    case SNil{}:
      False{}
    case SCon{c, t}:
      is_colon(c)

# s in lower case (ASCII), cut at each / and \, empty parts kept: "/a//b" is
# "", "a", "", "b". cur: the part so far, reversed.
def split.go(s: String, slash: Bool, cur: String, acc: List<&2, String>) -> List<&2, String>:
  match s slash:
    case SNil{} _:
      List.reverse(&2, String, String.reverse(cur) <> acc)
    case SCon{c, +t} True{}:
      split.go(t, slash_head(t), "", String.reverse(cur) <> acc)
    case SCon{c, +t} False{}:
      split.go(t, slash_head(t), SCon{Char.to_lower(c), cur}, acc)

def split(+s: String) -> List<&2, String>:
  split.go(s, slash_head(s), "", [])

# the text before the first ':', reversed
def part.cut(s: String, colon: Bool, acc: String) -> String:
  match s colon:
    case SNil{} _:
      acc
    case SCon{c, t} True{}:
      acc
    case SCon{c, +t} False{}:
      part.cut(t, colon_head(t), SCon{c, acc})

# s without the dots and spaces at its start
def part.trim(s: String, end: Bool) -> String:
  match s end:
    case SNil{} _:
      ""
    case SCon{c, +t} True{}:
      part.trim(t, end_head(t))
    case t False{}:
      t

def part.ends(+r: String) -> String:
  part.trim(r, end_head(r))

def clean.seg(s: String) -> Bool:
  match s:
    case "":
      False{}
    case ".":
      False{}
    case "..":
      False{}
    case _:
      True{}

def part.name(ok: Bool, s: String) -> String:
  match ok:
    case True{}:
      s
    case False{}:
      ""

# a part as the system reads it, "" when it names no place of its own. On Windows (a path
# with a drive d) "specs." and "specs " are "specs", and "a.md:x" (a stream of a file) is
# "a.md".
def part(+s: String, d: String) -> String:
  match d:
    case SNil{}:
      part.name(clean.seg(s), s)
    case _:
      String.reverse(part.ends(part.cut(s, colon_head(s), "")))

# ---------------------------------------------------------------------------
# From a folder along the parts of a path (acc: the parts so far, reversed)

def walk.up(acc: List<&2, String>) -> List<&2, String>:
  match acc:
    case Nil{}:
      []
    case h <> t:
      t

def walk.add(s: String, acc: List<&2, String>) -> List<&2, String>:
  match s:
    case SNil{}:
      acc
    case other:
      other <> acc

def is_up(h: String) -> Bool:
  match h:
    case "..":
      True{}
    case _:
      False{}

def walk.part(up: Bool, h: String, acc: List<&2, String>, d: String) -> List<&2, String>:
  match up:
    case True{}:
      walk.up(acc)
    case False{}:
      walk.add(part(h, d), acc)

def walk.go(xs: List<&2, String>, acc: List<&2, String>, +d: String) -> List<&2, String>:
  match xs:
    case Nil{}:
      List.reverse(&2, String, acc)
    case +h <> t:
      walk.go(t, walk.part(is_up(h), h, acc, d), d)

def walk(+d: String, xs: List<&2, String>, from: List<&2, String>) -> T.Path:
  T.Path{d, walk.go(xs, List.reverse(&2, String, from), d)}

def walk.from(m: Maybe<&2, T.Path>, xs: List<&2, String>) -> Maybe<&2, T.Path>:
  match m:
    case Some{T.Path{d, ys}}:
      Some{walk(d, xs, ys)}
    case None{}:
      None{}

# ---------------------------------------------------------------------------
# Where a path starts. ux: full paths start with / (Linux, macOS), there are no
# drives. cwd and home are None when they are not known.

def is_letter(c: Char) -> Bool:
  match c:
    case Chr{+x}:
      Bool.and(U32.is_lt(96, x), U32.is_lt(x, 123))

def is_drive(d: String) -> Bool:
  match d:
    case SCon{c, SNil{}}:
      is_letter(c)
    case _:
      False{}

def start.drive(ok: Bool, d: String, t: List<&2, String>) -> Maybe<&2, T.Path>:
  match ok:
    case True{}:
      Some{walk(d, t, [])}
    case False{}:
      None{}

def start.mnt(xs: List<&2, String>) -> Maybe<&2, T.Path>:
  match xs:
    case +d <> t:
      start.drive(is_drive(d), d, t)
    case Nil{}:
      None{}

# "c:" and the parts after it. c: alone, and c:specs, start in a folder of that drive
# that is not known.
def start.colon(h: String, t: List<&2, String>) -> Maybe<&2, T.Path>:
  match h t:
    case SCon{+c, SCon{d, SNil{}}} x <> r:
      start.drive(is_letter(c), SCon{c, SNil{}}, x <> r)
    case _ _:
      None{}

def is_device(h: String) -> Bool:
  match h:
    case "?":
      True{}
    case ".":
      True{}
    case _:
      False{}

def start.full(ok: Bool, xs: List<&2, String>) -> Maybe<&2, T.Path>:
  match ok xs:
    case True{} Con{x, Con{c, t}}:
      start.colon(c, t)
    case _ _:
      None{}

def start.device(xs: List<&2, String>) -> Maybe<&2, T.Path>:
  match xs:
    case Nil{}:
      None{}
    case +h <> t:
      start.full(is_device(h), h <> t)

def start.slash.k(slash: Bool, mnt: Bool, h: String, t: List<&2, String>) -> Maybe<&2, T.Path>:
  match slash mnt:
    case True{} _:
      start.device(t)
    case False{} True{}:
      start.mnt(t)
    case False{} False{}:
      start.mnt(h <> t)

# On Windows, /c/... is C: in Git Bash, /mnt/c/... is C: in WSL, and //?/C:/... is
# C: in every program. What else starts with / there (/tmp, /dev, //server) is not in
# a drive that is known.
def start.slash(xs: List<&2, String>) -> Maybe<&2, T.Path>:
  match xs:
    case Nil{}:
      None{}
    case +h <> t:
      start.slash.k(String.is_empty(h), String.eq(h, "mnt"), h, t)

def start.root(ux: Bool, t: List<&2, String>) -> Maybe<&2, T.Path>:
  match ux:
    case True{}:
      Some{walk("", t, [])}
    case False{}:
      start.slash(t)

def second_colon(h: String) -> Bool:
  match h:
    case SCon{c, t}:
      colon_head(t)
    case SNil{}:
      False{}

def start.drives(ux: Bool, h: String, t: List<&2, String>, cwd: Maybe<&2, T.Path>) -> Maybe<&2, T.Path>:
  match ux:
    case True{}:
      walk.from(cwd, h <> t)
    case False{}:
      start.colon(h, t)

def start.first.k(slash: Bool, tilde: Bool, colon: Bool, h: String, t: List<&2, String>, ux: Bool, cwd: Maybe<&2, T.Path>, home: Maybe<&2, T.Path>) -> Maybe<&2, T.Path>:
  match slash tilde colon:
    case True{} _ _:
      start.root(ux, t)
    case False{} True{} _:
      walk.from(home, t)
    case False{} False{} True{}:
      start.drives(ux, h, t, cwd)
    case False{} False{} False{}:
      walk.from(cwd, h <> t)

# h: the first part. ~name, the home of somebody else, is taken for a folder here.
def start.first(+h: String, t: List<&2, String>, ux: Bool, cwd: Maybe<&2, T.Path>, home: Maybe<&2, T.Path>) -> Maybe<&2, T.Path>:
  start.first.k(String.is_empty(h), String.eq(h, "~"), second_colon(h), h, t, ux, cwd, home)

def start(xs: List<&2, String>, ux: Bool, cwd: Maybe<&2, T.Path>, home: Maybe<&2, T.Path>) -> Maybe<&2, T.Path>:
  match xs:
    case Nil{}:
      None{}
    case h <> t:
      start.first(h, t, ux, cwd, home)

# stands in a word for a value that is not known
def hole() -> Char:
  Chr{2}

def hole_head(s: String) -> Bool:
  match s:
    case SNil{}:
      False{}
    case SCon{c, t}:
      Char.is_eq(c, hole())

# a control character that is no hole
def is_ctl(c: Char) -> Bool:
  match c:
    case Chr{+x}:
      Bool.or(Bool.and(U32.is_lt(x, 32), Bool.not(U32.is_eq(x, 2))), U32.is_eq(x, 127))

# s is empty, holds a control character, or begins with a hole. A hole after a known start
# is a part of a name: tmp/$X is taken for a place in tmp.
def bad.go(s: String, acc: Bool) -> Bool:
  match s:
    case SNil{}:
      acc
    case SCon{c, t}:
      bad.go(t, Bool.or(acc, is_ctl(c)))

def bad(+s: String) -> Bool:
  bad.go(s, Bool.or(String.is_empty(s), hole_head(s)))

def read.if(no: Bool, s: String, ux: Bool, cwd: Maybe<&2, T.Path>, home: Maybe<&2, T.Path>) -> Maybe<&2, T.Path>:
  match no:
    case True{}:
      None{}
    case False{}:
      start(split(s), ux, cwd, home)

def read(+s: String, ux: Bool, cwd: Maybe<&2, T.Path>, home: Maybe<&2, T.Path>) -> Maybe<&2, T.Path>:
  read.if(bad(s), s, ux, cwd, home)

# ---------------------------------------------------------------------------
# Path.norm

def clean.segs(xs: List<&2, String>) -> Bool:
  match xs:
    case Nil{}:
      True{}
    case x <> xt:
      Bool.and(clean.seg(x), clean.segs(xt))

def clean(p: T.Path) -> Bool:
  match p:
    case T.Path{d, xs}:
      clean.segs(xs)

# checks what the walk gave; the law norm_clean rests on it alone

def norm.fin.if(ok: Bool, p: T.Path) -> Maybe<&2, T.Path>:
  match ok:
    case True{}:
      Some{p}
    case False{}:
      None{}

def norm.fin(m: Maybe<&2, T.Path>) -> Maybe<&2, T.Path>:
  match m:
    case None{}:
      None{}
    case Some{+p}:
      norm.fin.if(clean(p), p)

def norm.at(+ux: Bool, cwd: String, home: String, raw: String) -> Maybe<&2, T.Path>:
  norm.fin(read(raw, ux, read(cwd, ux, None{}, None{}), read(home, ux, None{}, None{})))

# the path that the text raw names in the folder cwd. cwd and home are full paths
# as the system spells them; home tells which system it is. None when raw names no
# place that is known.
def norm(cwd: String, +home: String, raw: String) -> Maybe<&2, T.Path>:
  norm.at(String.starts_with(home, "/"), cwd, home, raw)

# ---------------------------------------------------------------------------
# The path of a rule

def child.parts(xs: List<&2, String>, +d: String) -> List<&2, String>:
  match xs:
    case Nil{}:
      []
    case h <> t:
      walk.add(part(h, d), child.parts(t, d))

# rel below p, its parts read as Path.norm reads them. "." and ".." are dropped,
# so a rule never reaches out of p.
def child(p: T.Path, rel: String) -> T.Path:
  match p:
    case T.Path{+d, xs}:
      T.Path{d, List.append(&2, String, xs, child.parts(split(rel), d))}
