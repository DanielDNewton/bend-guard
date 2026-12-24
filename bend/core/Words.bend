# bend-guard: what the words of a command stand for, once its text is cut. A word that holds
# the output of another command gets a hole for it, and the other command is read too. In a
# loop, a command is read once for each value of the variable.

import Base
import ./Types.bend as T
import ./Path.bend as Path
import ./Text.bend as Text
import ./Lex.bend as Lex

# the name of a command that stands for a text without an end, or one that is not read
def torn() -> String:
  "a text without an end"

def read.k(m: Maybe<&2, List<&2, Lex.Cmd>>, ps: Bool, text: String) -> List<&2, Lex.Cmd>:
  match m:
    case Some{cs}:
      cs
    case None{}:
      [Lex.Cmd{[torn()], [], Lex.Sep.Other{}, ps, False{}, text, []}]

# the commands in a text that a shell runs. deep: it is not read
def read(deep: Bool, +ps: Bool, env: List<&2, T.Arg>, +home: String, +text: String) -> List<&2, Lex.Cmd>:
  match deep:
    case True{}:
      read.k(None{}, ps, text)
    case False{}:
      read.k(Lex.commands(ps, env, home, text), ps, text)

# ---------------------------------------------------------------------------
# The output of a command in a word

# the last word that is no flag, or . when no other one is there. sub: the first one names
# no folder, but what is looked for
def plain(ws: List<&2, String>, +sub: Bool, +last: String) -> String:
  match ws:
    case Nil{}:
      last
    case +w <> t:
      +flag = String.starts_with(w, "-")
      plain(t, sub && flag, Text.pick.s(sub || flag, last, w))

# find begins with its folder, if it names one
def find_in(ws: List<&2, String>) -> String:
  match ws:
    case Nil{}:
      "."
    case +w <> t:
      Text.pick.s(String.starts_with(w, "-"), ".", w)

# -l, alone or among other flags, or --files-with-matches
def lists(ws: List<&2, String>, acc: Bool) -> Bool:
  match ws:
    case Nil{}:
      acc
    case +w <> t:
      lists(t, acc || (String.starts_with(w, "-") && Text.has_char(w, 'l')))

# where the files are whose names a program of bash prints, "" when that is not told
def found(+n: String, +ws: List<&2, String>) -> String:
  Text.pick.s(String.eq(n, "find"), find_in(ws),
    Text.pick.s(String.eq(n, "ls"), plain(ws, False{}, "."),
    Text.pick.s(Text.elem(n, ["fd", "fdfind"]) || (Text.elem(n, ["grep", "egrep", "rg"]) && lists(ws, False{})) || (String.eq(n, "git") && Text.elem("ls-files", ws)), plain(ws, True{}, "."), "")))

def in_folder(+d: String) -> String:
  Text.pick.s(String.is_empty(d), "", d ++ "/") ++ SCon{Path.hole(), ""}

# what they print, as far as that can be told: in PowerShell a list, else a file in a folder
def value.ps(cs: List<&2, Lex.Cmd>, acc: String) -> String:
  match cs:
    case Nil{}:
      acc
    case Con{Lex.Cmd{Nil{}, rs, x, ps, takes, doc, env}, t}:
      value.ps(t, acc)
    case Con{Lex.Cmd{Con{n, ws}, rs, x, ps, takes, doc, env}, t}:
      value.ps(t, acc ++ SCon{Lex.comma(), Lex.ps.prints(n <> ws, env)})

def value(ps: Bool, cs: List<&2, Lex.Cmd>) -> String:
  match ps cs:
    case True{} ds:
      Lex.rest(value.ps(ds, ""))
    case False{} Con{Lex.Cmd{Con{n, ws}, rs, x, p, takes, doc, env}, Nil{}}:
      in_folder(found(n, ws))
    case False{} _:
      SCon{Path.hole(), ""}

# word: so far, reversed. inner: the commands that stand in it
type Part is Data:
  Part{word: String, inner: List<&2, Lex.Cmd>}

def part.put(ps: Bool, +cs: List<&2, Lex.Cmd>, word: String, inner: List<&2, Lex.Cmd>) -> Part:
  Part{String.reverse.go(value(ps, cs), word), List.append(&2, Lex.Cmd, cs, inner)}

# $(( ... )) and (( ... )) of bash are no command, but like "..." they can hold some
def part.text(math: Bool, +text: String) -> String:
  match math:
    case True{}:
      ": \"" ++ text ++ "\""
    case False{}:
      text

def part.sub(+text: String, p: Part, +deep: Bool, +ps: Bool, env: List<&2, T.Arg>, +home: String) -> Part:
  match p:
    case Part{word, inner}:
      part.put(ps, read(deep, ps, env, home, part.text(Bool.not(ps) && String.starts_with(text, "(") && String.ends_with(text, ")"), text)), word, inner)

# in: c stands in the text of a command, which is text so far, reversed. mark: c is Lex.ran
def part.step(mark: Bool, in: Bool, c: Char, text: String, p: Part, +deep: Bool, +ps: Bool, env: List<&2, T.Arg>, +home: String) -> Part:
  match mark in p:
    case True{} True{} q:
      part.sub(String.reverse(text), q, deep, ps, env, home)
    case False{} False{} Part{word, inner}:
      Part{SCon{c, word}, inner}
    case _ _ q:
      q

def part(w: String, +in: Bool, +text: String, p: Part, +deep: Bool, +ps: Bool, +env: List<&2, T.Arg>, +home: String) -> Part:
  match w:
    case SNil{}:
      p
    case SCon{+c, t}:
      +mark = Char.is_eq(c, Lex.ran())
      part(t, (in || mark) && Bool.not(in && mark), Text.pick.s(in, SCon{c, text}, ""), part.step(mark, in, c, text, p, deep, ps, env, home), deep, ps, env, home)

# ---------------------------------------------------------------------------

# the words, and the commands that stood in them
type Words is Data:
  Words{ws: List<&2, String>, inner: List<&2, Lex.Cmd>}

def done(p: Part, ws: List<&2, String>) -> Words:
  match p:
    case Part{word, inner}:
      Words{String.reverse(word) <> ws, inner}

def words.go(ws: List<&2, String>, acc: Words, +deep: Bool, +ps: Bool, +env: List<&2, T.Arg>, +home: String) -> Words:
  match ws acc:
    case Nil{} Words{rev, inner}:
      Words{List.reverse(&2, String, rev), inner}
    case w <> t Words{rev, inner}:
      words.go(t, done(part(w, False{}, "", Part{"", inner}, deep, ps, env, home), rev), deep, ps, env, home)

def words(ws: List<&2, String>, deep: Bool, ps: Bool, env: List<&2, T.Arg>, home: String) -> Words:
  words.go(ws, Words{[], []}, deep, ps, env, home)

# ---------------------------------------------------------------------------
# The same for the files of redirects

type Redirs is Data:
  Redirs{rs: List<&2, T.Redir>, inner: List<&2, Lex.Cmd>}

def file(to: Bool, p: String) -> T.Redir:
  match to:
    case True{}:
      T.ToFile{p}
    case False{}:
      T.FromFile{p}

def redir(w: Words, to: Bool, rs: List<&2, T.Redir>, +inner: List<&2, Lex.Cmd>) -> Redirs:
  match w:
    case Words{Con{p, t}, more}:
      Redirs{file(to, p) <> rs, List.append(&2, Lex.Cmd, more, inner)}
    case Words{Nil{}, more}:
      Redirs{rs, inner}

def redirs.go(rs: List<&2, T.Redir>, acc: Redirs, +deep: Bool, +ps: Bool, +env: List<&2, T.Arg>, +home: String) -> Redirs:
  match rs acc:
    case Nil{} a:
      a
    case T.ToFile{p} <> t Redirs{done, inner}:
      redirs.go(t, redir(words([p], deep, ps, env, home), True{}, done, inner), deep, ps, env, home)
    case T.FromFile{p} <> t Redirs{done, inner}:
      redirs.go(t, redir(words([p], deep, ps, env, home), False{}, done, inner), deep, ps, env, home)

def redirs(rs: List<&2, T.Redir>, deep: Bool, ps: Bool, env: List<&2, T.Arg>, home: String) -> Redirs:
  redirs.go(rs, Redirs{[], []}, deep, ps, env, home)

# ---------------------------------------------------------------------------
# A command in a loop. When its words hold a variable with several values, it is read once
# for each value. A second variable of that kind gets a hole.

type Turn is Data:
  Turn{ws: List<&2, String>, rs: List<&2, T.Redir>}

def group.first(b: Bool) -> Maybe<&2, String>:
  match b:
    case True{}:
      Some{""}
    case False{}:
      None{}

def group.next(end: Bool, cur: String) -> Maybe<&2, String>:
  match end:
    case True{}:
      None{}
    case False{}:
      Some{cur}

# the first group in w (Lex.group), or was. in: a group that begins in w, so far, reversed
def group(w: String, in: Maybe<&2, String>, was: String) -> String:
  match w in was:
    case _ _ SCon{c, t}:
      SCon{c, t}
    case SNil{} _ SNil{}:
      ""
    case SCon{+c, t} None{} SNil{}:
      group(t, group.first(Char.is_eq(c, Lex.once())), "")
    case SCon{+c, t} Some{+cur} SNil{}:
      group(t, Some{SCon{c, cur}}, Text.pick.s(Char.is_eq(c, Lex.done()), String.reverse(cur), ""))

def group.ws(ws: List<&2, String>, was: String) -> String:
  match ws:
    case Nil{}:
      was
    case w <> t:
      group.ws(t, group(w, None{}, was))

def path_of(r: T.Redir) -> String:
  match r:
    case T.ToFile{p}:
      p
    case T.FromFile{p}:
      p

def group.rs(rs: List<&2, T.Redir>, was: String) -> String:
  match rs:
    case Nil{}:
      was
    case r <> t:
      group.rs(t, group(path_of(r), None{}, was))

# w with v for the group key. in: as above
def set(w: String, in: Maybe<&2, String>, +key: String, +v: String, +acc: String) -> String:
  match w in:
    case SNil{} _:
      String.reverse(acc)
    case SCon{+c, t} None{}:
      +open = Char.is_eq(c, Lex.once())
      set(t, group.first(open), key, v, Text.pick.s(open, acc, SCon{c, acc}))
    case SCon{+c, t} Some{+cur}:
      +end = Char.is_eq(c, Lex.done())
      set(t, group.next(end, SCon{c, cur}), key, v, Text.pick.s(end, String.reverse.go(Text.pick.s(String.eq(String.reverse(cur), key), v, SCon{Path.hole(), ""}), acc), acc))

def set.ws(ws: List<&2, String>, +key: String, +v: String, acc: List<&2, String>) -> List<&2, String>:
  match ws:
    case Nil{}:
      List.reverse(&2, String, acc)
    case w <> t:
      set.ws(t, key, v, set(w, None{}, key, v, "") <> acc)

def set.rs(rs: List<&2, T.Redir>, +key: String, +v: String) -> List<&2, T.Redir>:
  match rs:
    case Nil{}:
      []
    case T.ToFile{p} <> t:
      T.ToFile{set(p, None{}, key, v, "")} <> set.rs(t, key, v)
    case T.FromFile{p} <> t:
      T.FromFile{set(p, None{}, key, v, "")} <> set.rs(t, key, v)

def turns.go(vs: List<&2, String>, +key: String, +ws: List<&2, String>, +rs: List<&2, T.Redir>) -> List<&2, Turn>:
  match vs:
    case Nil{}:
      []
    case +v <> t:
      Turn{set.ws(ws, key, v, []), set.rs(rs, key, v)} <> turns.go(t, key, ws, rs)

def turns.k(none: Bool, deep: Bool, +key: String, ws: List<&2, String>, rs: List<&2, T.Redir>) -> List<&2, Turn>:
  match none deep:
    case True{} _:
      [Turn{ws, rs}]
    case False{} True{}:
      turns.go([SCon{Path.hole(), ""}], key, ws, rs)
    case False{} False{}:
      turns.go(String.split(key, Lex.next()), key, ws, rs)

def turns(+ws: List<&2, String>, +rs: List<&2, T.Redir>, deep: Bool) -> List<&2, Turn>:
  +key = group.rs(rs, group.ws(ws, ""))
  turns.k(String.is_empty(key), deep, key, ws, rs)

# ---------------------------------------------------------------------------

# a command as it is read: the turns of a loop, and the commands that stand in its words.
# cost: how much of what may be read again it takes (ModelShell).
type Read is Data:
  Read{turns: List<&2, Turn>, inner: List<&2, Lex.Cmd>, cost: Nat}

# w with v for Lex.item
def fill(w: String, +v: String, +acc: String) -> String:
  match w:
    case SNil{}:
      String.reverse(acc)
    case SCon{+c, t}:
      fill(t, v, String.reverse.go(Text.pick.s(Char.is_eq(c, Lex.item()), v, SCon{c, ""}), acc))

def fill.ws(ws: List<&2, String>, +v: String, acc: List<&2, String>) -> List<&2, String>:
  match ws:
    case Nil{}:
      List.reverse(&2, String, acc)
    case w <> t:
      fill.ws(t, v, fill(w, v, "") <> acc)

def fill.rs(rs: List<&2, T.Redir>, +v: String) -> List<&2, T.Redir>:
  match rs:
    case Nil{}:
      []
    case T.ToFile{p} <> t:
      T.ToFile{fill(p, v, "")} <> fill.rs(t, v)
    case T.FromFile{p} <> t:
      T.FromFile{fill(p, v, "")} <> fill.rs(t, v)

def is_mark(c: Char) -> Bool:
  match c:
    case Chr{+x}:
      U32.is_lt(2, x) && U32.is_lt(x, 8)

def marked(w: String, acc: Bool) -> Bool:
  match w:
    case SNil{}:
      acc
    case SCon{c, t}:
      marked(t, acc || is_mark(c))

def marked.ws(ws: List<&2, String>, acc: Bool) -> Bool:
  match ws:
    case Nil{}:
      acc
    case w <> t:
      marked.ws(t, marked(w, acc))

def paths(rs: List<&2, T.Redir>) -> List<&2, String>:
  match rs:
    case Nil{}:
      []
    case r <> t:
      path_of(r) <> paths(t)

def size(ws: List<&2, String>, acc: Nat) -> Nat:
  match ws:
    case Nil{}:
      acc
    case w <> t:
      size(t, Nat.add(String.length(w), acc))

# a turn after the first one costs as much as 1000 characters
def priced(+ts: List<&2, Turn>, inner: List<&2, Lex.Cmd>, size: Nat) -> Read:
  Read{ts, inner, Nat.add(size, Nat.mul(Nat.sub(List.length(&2, Turn, ts), 1n), 1000n))}

def all.turns(w: Words, r: Redirs, size: Nat, deep: Bool, +item: String) -> Read:
  match w r:
    case Words{ws, inner} Redirs{rs, more}:
      priced(turns(fill.ws(ws, item, []), fill.rs(rs, item), deep), List.append(&2, Lex.Cmd, inner, more), size)

def all.k(marks: Bool, +size: Nat, left: Nat, ws: List<&2, String>, rs: List<&2, T.Redir>, +ps: Bool, +env: List<&2, T.Arg>, +home: String, item: String) -> Read:
  match marks:
    case False{}:
      Read{[Turn{ws, rs}], [], 0n}
    case True{}:
      +deep = Nat.is_lt(left, size)
      all.turns(words(ws, deep, ps, env, home), redirs(rs, deep, ps, env, home), size, deep, item)

# left: how much may still be read again. item: what Lex.item stands for
def all(+ws: List<&2, String>, +rs: List<&2, T.Redir>, left: Nat, ps: Bool, env: List<&2, T.Arg>, home: String, item: String) -> Read:
  +files = paths(rs)
  all.k(marked.ws(ws, marked.ws(files, False{})), size(ws, size(files, 0n)), left, ws, rs, ps, env, home, item)
