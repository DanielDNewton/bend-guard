# bend-guard: cuts the text of a shell command into simple commands, each with its
# words and redirects. One machine reads bash and PowerShell (ps). It goes through
# the text once, a character at a time; k is the class of the character, n the class
# of the next one.
#
# A word can hold characters that no text has: hole, for a value that is not known, ran,
# around the text of a command whose output is a part of the word, comma, between the
# elements of a list of PowerShell, once, next and done, around and between the values
# that a variable has one after the other in a loop, and item, for $_ of PowerShell and for
# the variable of a while read. Words.bend resolves them.

import Base
import ./Types.bend as T
import ./Path.bend as Path
import ./Text.bend as Text

def ran() -> Char:
  Chr{3}

def comma() -> Char:
  Chr{1}

def once() -> Char:
  Chr{4}

def next() -> Char:
  Chr{5}

def done() -> Char:
  Chr{6}

def item() -> Char:
  Chr{7}

# a { of PowerShell. Each: the block works on what comes through the |. Keeps: it chooses
# or sorts that. Sure: it runs only if the command before it succeeded, if ($?) {
type Block is Data:
  Block.Plain{}
  Block.Each{}
  Block.Keeps{}
  Block.Sure{}

# what stands before a command: &&, |, ||, the parentheses of a subshell in bash, the braces
# of a block in PowerShell, or something else. A ) of PowerShell is a Close too. Enter and
# Leave stand around the commands of a text that a command runs (ModelShell).

type Sep is Data:
  Sep.And{}
  Sep.Pipe{}
  Sep.Or{}
  Sep.Open{}
  Sep.Close{}
  Sep.Begin{b: Block}
  Sep.End{}
  Sep.Enter{}
  Sep.Leave{}
  Sep.Other{}

type Cmd is Data:
  # takes: it has a heredoc. doc: the text of its heredoc or here-string. env: the
  # variables that have a value there.
  Cmd{argv: List<&2, String>, redirs: List<&2, T.Redir>, sep: Sep, ps: Bool, takes: Bool, doc: String, env: List<&2, T.Arg>}

# ---------------------------------------------------------------------------
# Classes of characters

type K is Data:
  K.Sp{}
  K.Nl{}
  K.Semi{}
  K.Amp{}
  K.Bar{}
  K.Lt{}
  K.Gt{}
  K.Lp{}
  K.Rp{}
  K.Lb{}
  K.Rb{}
  K.Sq{}
  K.Dq{}
  K.Esc{}      # \ in bash, ` in PowerShell
  K.Tick{}     # ` in bash
  K.Dollar{}
  K.Hash{}
  K.At{}       # PowerShell
  K.Comma{}    # PowerShell
  K.Eq{}       # PowerShell
  K.Other{}
  K.End{}      # after the last character

def k.bash(c: Char) -> K:
  match c:
    case Chr{92}:
      K.Esc{}
    case Chr{96}:
      K.Tick{}
    case _:
      K.Other{}

# PowerShell reads the typographic quotes as quotes too.
def k.pwsh(c: Char) -> K:
  match c:
    case Chr{96}:
      K.Esc{}
    case Chr{64}:
      K.At{}
    case Chr{44}:
      K.Comma{}
    case Chr{61}:
      K.Eq{}
    case Chr{160}:
      K.Sp{}
    case Chr{8216}:
      K.Sq{}
    case Chr{8217}:
      K.Sq{}
    case Chr{8218}:
      K.Sq{}
    case Chr{8219}:
      K.Sq{}
    case Chr{8220}:
      K.Dq{}
    case Chr{8221}:
      K.Dq{}
    case Chr{8222}:
      K.Dq{}
    case _:
      K.Other{}

def k.shell(ps: Bool, c: Char) -> K:
  match ps:
    case True{}:
      k.pwsh(c)
    case False{}:
      k.bash(c)

def k.both(c: Char) -> K:
  match c:
    case Chr{32}:
      K.Sp{}
    case Chr{9}:
      K.Sp{}
    case Chr{13}:
      K.Sp{}
    case Chr{10}:
      K.Nl{}
    case Chr{59}:
      K.Semi{}
    case Chr{38}:
      K.Amp{}
    case Chr{124}:
      K.Bar{}
    case Chr{60}:
      K.Lt{}
    case Chr{62}:
      K.Gt{}
    case Chr{40}:
      K.Lp{}
    case Chr{41}:
      K.Rp{}
    case Chr{123}:
      K.Lb{}
    case Chr{125}:
      K.Rb{}
    case Chr{39}:
      K.Sq{}
    case Chr{34}:
      K.Dq{}
    case Chr{36}:
      K.Dollar{}
    case Chr{35}:
      K.Hash{}
    case _:
      K.Other{}

def k.pick(k: K, other: K) -> K:
  match k:
    case K.Other{}:
      other
    case x:
      x

def k.of(ps: Bool, +c: Char) -> K:
  k.pick(k.both(c), k.shell(ps, c))

def k.head(ps: Bool, s: String) -> K:
  match s:
    case SNil{}:
      K.End{}
    case SCon{c, t}:
      k.of(ps, c)

# ---------------------------------------------------------------------------
# Variables. Names are compared with Path.Seg.eq (laws/lex).

def var.get.k(c: Bool, v: String, rest: Maybe<&2, String>) -> Maybe<&2, String>:
  match c:
    case True{}:
      Some{v}
    case False{}:
      rest

def var.get(e: List<&2, T.Arg>, +n: String) -> Maybe<&2, String>:
  match e:
    case Nil{}:
      None{}
    case Con{T.Arg{k, v}, t}:
      var.get.k(Path.Seg.eq(k, n), v, var.get(t, n))

def var.del.k(c: Bool, a: T.Arg, rest: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match c:
    case True{}:
      rest
    case False{}:
      a <> rest

def var.del(e: List<&2, T.Arg>, +n: String) -> List<&2, T.Arg>:
  match e:
    case Nil{}:
      []
    case Con{T.Arg{+k, v}, t}:
      var.del.k(Path.Seg.eq(k, n), T.Arg{k, v}, var.del(t, n))

def var.set(e: List<&2, T.Arg>, +n: String, v: String) -> List<&2, T.Arg>:
  T.Arg{n, v} <> var.del(e, n)

# the word so far (reversed) with the characters of a value after it
def var.ins(v: String, cur: String) -> String:
  String.append(String.reverse(v), cur)

# names that have a value without being set
def var.given.bash(n: String, home: String) -> Maybe<&2, String>:
  match n:
    case "HOME":
      Some{home}
    case "USERPROFILE":
      Some{home}
    case "PWD":
      Some{"."}
    case "pwd":
      Some{"."}
    case _:
      None{}

def var.given.pwsh(n: String, home: String) -> Maybe<&2, String>:
  match n:
    case "home":
      Some{home}
    case "env:userprofile":
      Some{home}
    case "env:home":
      Some{home}
    case "pwd":
      Some{"."}
    case "get-location":
      Some{"."}
    case "_":
      Some{SCon{item(), ""}}
    case "psitem":
      Some{SCon{item(), ""}}
    case "true":
      Some{"$true"}
    case "false":
      Some{"$false"}
    case "null":
      Some{"$null"}
    case _:
      None{}

def var.given(ps: Bool, n: String, home: String) -> Maybe<&2, String>:
  match ps:
    case True{}:
      var.given.pwsh(n, home)
    case False{}:
      var.given.bash(n, home)

def var.or(a: Maybe<&2, String>, b: Maybe<&2, String>) -> Maybe<&2, String>:
  match a:
    case Some{v}:
      Some{v}
    case None{}:
      b

# PowerShell does not tell upper from lower case in a name
def var.key(ps: Bool, n: String) -> String:
  match ps:
    case True{}:
      Text.low(n)
    case False{}:
      n

def rest(s: String) -> String:
  match s:
    case SNil{}:
      ""
    case SCon{c, t}:
      t

# v with a hole for each part between two of the characters ds
def flat.go(s: String, +ds: String, +in: Bool, +acc: String) -> String:
  match s:
    case SNil{}:
      String.reverse(acc)
    case SCon{+c, t}:
      +d = Text.has_char(ds, c)
      flat.go(t, ds, (in || d) && Bool.not(in && d), Text.pick.s(in, acc, SCon{Text.pick.c(d, Path.hole(), c), acc}))

# a value without the texts of commands, which would run again at each use
def still(v: String) -> String:
  flat.go(v, SCon{ran(), ""}, False{}, "")

# a program that can print the paths of files
def finds(w: String) -> Bool:
  Text.elem(w, ["find", "ls", "grep", "egrep", "rg", "fd", "fdfind", "git"])

# v is the output of such a program. Its text stays, for Words, when it holds no variable: that
# could be the one of the loop itself.
def is_found(+v: String) -> Bool:
  String.starts_with(v, SCon{ran(), ""}) && Bool.not(Text.has_any(v, "$`")) && finds(Text.head(Text.cut(rest(v), 32)))

def group.one(+v: String) -> String:
  Text.pick.s(is_found(v), v, flat.go(v, SCon{ran(), SCon{once(), SCon{done(), ""}}}, False{}, ""))

def group.go(vs: List<&2, String>, acc: String) -> String:
  match vs:
    case Nil{}:
      acc ++ SCon{done(), ""}
    case Con{v, Nil{}}:
      acc ++ group.one(v) ++ SCon{done(), ""}
    case Con{v, t}:
      group.go(t, acc ++ group.one(v) ++ SCon{next(), ""})

def group.k(few: Bool, vs: List<&2, String>) -> String:
  match few:
    case True{}:
      group.go(vs, SCon{once(), ""})
    case False{}:
      SCon{Path.hole(), ""}

# the value of a variable that is one of vs after the other; more than 8 are not told apart
def group(+vs: List<&2, String>) -> String:
  group.k(Nat.is_lt(List.length(&2, String, vs), 9n), vs)

# $x.FullName of PowerShell is a path, as $x is
def var.path(+n: String, +c: Text.Cut) -> String:
  Text.pick.s(Text.elem(Text.tail(c), ["path", "fullname", "providerpath"]), Text.head(c), n)

# The text of $( ... ) is looked up as a name too, so the folder of the shell is pwd.
def var.look(+ps: Bool, e: List<&2, T.Arg>, +n: String, home: String) -> Maybe<&2, String>:
  +k = Text.pick.s(ps, var.path(n, Text.cut(n, 46)), n)
  var.or(var.get(e, k), var.given(ps, k, home))

# A value that doubles itself again and again would fill the memory, so a long one is not known.
def var.put(e: List<&2, T.Arg>, n: String, +v: String) -> List<&2, T.Arg>:
  var.set(e, n, Text.pick.s(Nat.is_lt(String.length(v), 10000n), v, SCon{Path.hole(), ""}))

# ---------------------------------------------------------------------------
# What the machine holds

# the word in progress, reversed; q: it has a quoted part
type W is Data:
  W.No{}
  W.In{cur: String, q: Bool}

# where the word goes when it ends
type To is Data:
  To.Argv{}
  To.File{}
  To.From{}
  To.Doc{strip: Bool}       # it is the end word of a heredoc; strip: <<-
  To.Here{}                 # it is a here-string
  To.Drop{}

type Doc is Data:
  Doc.No{}
  # the heredoc begins after this line; own: the << stands in the command in progress
  Doc.Wait{end: String, strip: Bool, own: Bool}
  Doc.Here{text: String}

# argv, redirs, sep: the command in progress, its lists reversed. head: its name has not
# come yet (in PowerShell: no & came before it). forget: its words name variables that get
# another value. cmds: the commands before it, reversed.
type A is Data:
  A{argv: List<&2, String>, redirs: List<&2, T.Redir>, sep: Sep, head: Bool, forget: Bool, cmds: List<&2, Cmd>, env: List<&2, T.Arg>, doc: Doc}

type B is Data:
  B{w: W, to: To, a: A}

def start(env: List<&2, T.Arg>) -> B:
  B{W.No{}, To.Argv{}, A{[], [], Sep.Other{}, True{}, False{}, [], env, Doc.No{}}}

def add(b: B, c: Char) -> B:
  match b:
    case B{W.No{}, to, a}:
      B{W.In{SCon{c, ""}, False{}}, to, a}
    case B{W.In{cur, q}, to, a}:
      B{W.In{SCon{c, cur}, q}, to, a}

# a quote: a word is in progress, though it can be empty
def open(b: B) -> B:
  match b:
    case B{W.No{}, to, a}:
      B{W.In{"", True{}}, to, a}
    case B{W.In{cur, q}, to, a}:
      B{W.In{cur, True{}}, to, a}

# a value joins the word
def adds(b: B, v: String) -> B:
  match b:
    case B{W.No{}, to, a}:
      B{W.In{var.ins(v, ""), False{}}, to, a}
    case B{W.In{cur, q}, to, a}:
      B{W.In{var.ins(v, cur), q}, to, a}

# the word in progress has no character yet
def blank_word(b: B) -> Bool:
  match b:
    case B{W.In{SCon{c, t}, q}, to, a}:
      False{}
    case _:
      True{}

def quoted.k(tilde: Bool, b: B, c: Char) -> B:
  match tilde:
    case True{}:
      adds(b, "./~")
    case False{}:
      add(b, c)

# A quoted character. In bash a quoted ~ is not the home folder: it is written ./~
def quoted(+b: B, +c: Char, ps: Bool) -> B:
  quoted.k(Text.is_char(c, 126) && blank_word(b) && Bool.not(ps), b, c)

def pick.w(b: Bool, s: String) -> String:
  match b:
    case True{}:
      SCon{Path.hole(), s}
    case False{}:
      s

def to(b: B, x: To) -> B:
  match b:
    case B{w, was, a}:
      B{w, x, a}

def env_of(b: B) -> List<&2, T.Arg>:
  match b:
    case B{w, x, A{argv, redirs, se, head, forget, cmds, env, doc}}:
      env

def no_word(b: B) -> Bool:
  match b:
    case B{W.No{}, x, a}:
      True{}
    case _:
      False{}

# no word of the command has come
def first(b: B) -> Bool:
  match b:
    case B{W.No{}, x, A{Nil{}, redirs, se, head, forget, cmds, env, doc}}:
      True{}
    case _:
      False{}

# ---------------------------------------------------------------------------
# A word ends

# how far the start of a text is a name and =
type Asg is Data:
  Asg.Start{}
  Asg.Name{}
  Asg.Yes{}
  Asg.No{}

def asg.k(st: Asg, name: Bool, digit: Bool, equals: Bool) -> Asg:
  match st name digit equals:
    case Asg.Start{} True{} _ _:
      Asg.Name{}
    case Asg.Name{} True{} _ _:
      Asg.Name{}
    case Asg.Name{} False{} True{} _:
      Asg.Name{}
    case Asg.Name{} False{} False{} True{}:
      Asg.Yes{}
    case _ _ _ _:
      Asg.No{}

def assigns.go(s: String, st: Asg) -> Bool:
  match s st:
    case _ Asg.Yes{}:
      True{}
    case _ Asg.No{}:
      False{}
    case SNil{} _:
      False{}
    case SCon{+c, t} x:
      assigns.go(t, asg.k(x, Text.is_letter(c), Text.is_digit(c), Text.is_char(c, 61)))

# s is NAME=...
def assigns(s: String) -> Bool:
  assigns.go(s, Asg.Start{})


# e with NAME set by the text NAME=value; at: the text begins with =
def set_text(s: String, at: Bool, name: String, e: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match s at:
    case t True{}:
      var.put(e, String.reverse(name), still(rest(t)))
    case SNil{} False{}:
      e
    case SCon{c, +t} False{}:
      set_text(t, Text.head_is(t, 61), SCon{c, name}, e)

# words after which the name of the command still comes
def before(+w: String) -> Bool:
  Text.elem(w, ["export", "local", "declare", "readonly", "env", "sudo", "if", "then", "elif", "else", "while", "until", "do", "!", "time", "{"])

# the top of the repository, when that is the folder of the shell
def top() -> String:
  "git rev-parse --show-toplevel"

# commands whose words are names that get another value, or none
def forgets(+w: String) -> Bool:
  Text.elem(w, ["unset", "for", "read", "select", "mapfile", "readarray"])

def word.k(asg: Bool, forget: Bool, +w: String, +head: Bool, argv: List<&2, String>, redirs: List<&2, T.Redir>, se: Sep, cmds: List<&2, Cmd>, env: List<&2, T.Arg>, doc: Doc) -> A:
  match asg forget:
    case True{} _:
      A{w <> argv, redirs, se, True{}, False{}, cmds, set_text(w, False{}, "", env), doc}
    case False{} True{}:
      A{w <> argv, redirs, se, False{}, True{}, cmds, var.del(env, w), doc}
    case False{} False{}:
      A{w <> argv, redirs, se, head && before(w), head && forgets(w), cmds, env, doc}

# In PowerShell a variable is set with $name = value, or [type]$name = value.
def ps.sets(+n: String, o: String) -> Bool:
  (String.starts_with(n, "$") || String.starts_with(n, "[")) && Text.elem(o, ["=", "+="])

# A quoted text where a command can stand is data there, as if Write-Output told it.
def ps.data(argv: List<&2, String>, q: Bool) -> List<&2, String>:
  match argv:
    case Nil{}:
      Text.pick.l(q, ["write-output"], [])
    case Con{+o, Con{+n, Nil{}}}:
      Text.pick.l(q && ps.sets(n, o), ["write-output", o, n], [o, n])
    case other:
      other

# The value is known when it is one quoted text; until then the variable has none. After
# $name in, a loop gives it others.
def ps.name(b: Bool, n: String, e: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match b:
    case True{}:
      var.del(e, rest(n))
    case False{}:
      e

def ps.lose(+argv: List<&2, String>, +w: String, e: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match argv:
    case Con{+n, Nil{}}:
      ps.name(ps.sets(n, w) || String.eq(w, "in"), n, e)
    case _:
      e


# the elements of a word that is a list
def elements.go(s: String, mark: Bool, cur: String, acc: List<&2, String>) -> List<&2, String>:
  match s mark:
    case SNil{} _:
      List.reverse(&2, String, String.reverse(cur) <> acc)
    case SCon{c, +t} True{}:
      elements.go(t, Text.head_is(t, 1), "", String.reverse(cur) <> acc)
    case SCon{c, +t} False{}:
      elements.go(t, Text.head_is(t, 1), SCon{c, cur}, acc)

def elements(+w: String) -> List<&2, String>:
  elements.go(w, Text.head_is(w, 1), "", [])

# acc, a text in reverse, with w behind it, whose elements get a / between them
def slashed(w: String, acc: String) -> String:
  match w:
    case SNil{}:
      acc
    case SCon{+c, t}:
      slashed(t, SCon{Text.pick.c(Char.is_eq(c, comma()), '/', c), acc})

# the texts ws with / between them. A word with a - is the name of a parameter.
def joined(ws: List<&2, String>, +acc: String) -> String:
  match ws:
    case Nil{}:
      Text.pick.s(String.is_empty(acc), ".", rest(String.reverse(acc)))
    case +w <> t:
      joined(t, Text.pick.s(String.starts_with(w, "-"), acc, slashed(w, SCon{'/', acc})))

# 'a' + 'b'. plus: a + comes next. ok: it did so far
def summed(ws: List<&2, String>, +plus: Bool, ok: Bool, acc: String) -> String:
  match ws:
    case Nil{}:
      Text.pick.s(plus && ok, String.reverse(acc), SCon{Path.hole(), ""})
    case +w <> t:
      summed(t, Bool.not(plus), ok && (Bool.not(plus) || String.eq(w, "+")), String.reverse.go(Text.pick.s(plus, "", w), acc))

def or_hole(m: Maybe<&2, String>) -> String:
  match m:
    case Some{v}:
      v
    case None{}:
      SCon{Path.hole(), ""}

# what a command of PowerShell prints: a text, a path, or something in a folder. A hole when
# that is not told.
def ps.prints(ws: List<&2, String>, +e: List<&2, T.Arg>) -> String:
  match ws:
    case Nil{}:
      ""
    case +n <> +t:
      +l = Text.low(n)
      Text.pick.s(String.eq(l, "write-output"), summed(t, False{}, True{}, ""),
        Text.pick.s(Text.elem(l, ["join-path", "resolve-path", "rvpa", "convert-path", "get-location", "gl", "pwd", "get-item", "gi", "[io.path]::combine"]), joined(t, ""),
        Text.pick.s(Text.elem(l, ["get-childitem", "gci", "ls", "dir"]), joined(t, "") ++ SCon{'/', SCon{Path.hole(), ""}},
        or_hole(var.get(e, Text.spaced(n <> t))))))

# n = and n in: the variable n has the value v, or the elements of v one after the other
def ps.bind(in: Bool, n: String, v: String, e: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match in:
    case True{}:
      var.put(e, rest(n), group(elements(v)))
    case False{}:
      var.put(e, rest(n), still(v))

# What an earlier command is to the value that stands behind it: $n = ( and $n = @( take it, as
# do these with in, an element of the same list comes before it, and a ) ends the search.
type Owner is Data:
  Owner.No{}
  Owner.Skip{}
  Owner.More{v: String}
  Owner.At{n: String, in: Bool}

def owner.k(sets: Bool, data: Bool, n: String, +o: String) -> Owner:
  match sets data:
    case True{} _:
      Owner.At{n, String.eq(o, "in")}
    case False{} True{}:
      Owner.More{o}
    case False{} False{}:
      Owner.No{}

def takes_value(+n: String, +o: String) -> Bool:
  String.starts_with(n, "$") && Text.elem(o, ["=", "in"])

def owner(cs: List<&2, Cmd>) -> Owner:
  match cs:
    case Con{Cmd{ws, rs, Sep.Close{}, ps, takes, doc, env}, t}:
      Owner.No{}
    case Con{Cmd{Nil{}, rs, x, ps, takes, doc, env}, t}:
      Owner.Skip{}
    case Con{Cmd{Con{+n, Con{+o, Nil{}}}, rs, x, ps, takes, doc, env}, t}:
      owner.k(takes_value(n, o), String.eq(n, "write-output"), n, o)
    case Con{Cmd{Con{+n, Con{+o, Con{c, Nil{}}}}, rs, x, ps, takes, doc, env}, t}:
      owner.k(takes_value(n, o) && String.eq(c, "@"), False{}, n, o)
    case _:
      Owner.No{}

# v: what the command after cs prints, and the elements between. n: how many commands it looks
# back, so that a long list takes no long time; what comes after that many elements is not seen.
def ps.own(cs: List<&2, Cmd>, o: Owner, n: Nat, v: String, e: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match cs o n:
    case _ Owner.At{x, in} _:
      ps.bind(in, x, v, e)
    case Con{c, +t} Owner.Skip{} 1n+k:
      ps.own(t, owner(t), k, v, e)
    case Con{c, +t} Owner.More{u} 1n+k:
      ps.own(t, owner(t), k, u ++ SCon{comma(), v}, e)
    case _ _ _:
      e

# argv: a command after cs, which can be the value of a variable
def ps.behind(o: Owner, cs: List<&2, Cmd>, argv: List<&2, String>, +e: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match o:
    case Owner.No{}:
      e
    case x:
      ps.own(cs, x, 50n, ps.prints(argv, e), e)

def ps.keep.k(sets: Bool, argv: List<&2, String>, n: String, +o: String, c: String, t: List<&2, String>, +cs: List<&2, Cmd>, +e: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match sets t:
    case False{} _:
      ps.behind(owner(cs), cs, argv, e)
    case True{} Nil{}:
      ps.bind(String.eq(o, "in"), n, c, e)
    case True{} Con{x, r}:
      ps.bind(String.eq(o, "in"), n, ps.prints(c <> x <> r, e), e)

# e after the command argv. cs: the commands before it, the last first
def ps.keep(argv: List<&2, String>, +cs: List<&2, Cmd>, e: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match argv:
    case Con{+n, Con{+o, Con{+c, +t}}}:
      ps.keep.k(takes_value(n, o), n <> o <> c <> t, n, o, c, t, cs, e)
    case Con{n, t}:
      ps.behind(owner(cs), cs, n <> t, e)
    case Nil{}:
      e

def told.k(+v: String, +w: String) -> List<&2, String>:
  Text.pick.l(String.is_empty(v), [w], ["write-output", v])

def or_empty(m: Maybe<&2, String>) -> String:
  match m:
    case Some{v}:
      v
    case None{}:
      ""

# a variable that stands alone prints its value
def told(ps: Bool, ws: List<&2, String>, e: List<&2, T.Arg>) -> List<&2, String>:
  match ps ws:
    case True{} Con{+w, Nil{}}:
      told.k(Text.pick.s(String.starts_with(w, "$"), or_empty(var.look(True{}, e, rest(w), "")), ""), w)
    case _ us:
      us

def word(a: A, +w: String, q: Bool, ps: Bool) -> A:
  match a ps:
    case A{argv, redirs, se, +head, forget, cmds, env, doc} False{}:
      word.k(head && assigns(w), forget, w, head, argv, redirs, se, cmds, env, doc)
    case A{+argv, redirs, se, +head, forget, cmds, env, doc} True{}:
      A{w <> ps.data(argv, q && head), redirs, se, head, forget, cmds, ps.lose(argv, w, env), doc}

def put(x: To, a: A, w: String, q: Bool, ps: Bool) -> B:
  match x a:
    case To.Argv{} y:
      B{W.No{}, To.Argv{}, word(y, w, q, ps)}
    case To.File{} A{argv, redirs, se, head, forget, cmds, env, doc}:
      B{W.No{}, To.Argv{}, A{argv, T.ToFile{w} <> redirs, se, head, forget, cmds, env, doc}}
    case To.From{} A{argv, redirs, se, head, forget, cmds, env, doc}:
      B{W.No{}, To.Argv{}, A{argv, T.FromFile{w} <> redirs, se, head, forget, cmds, env, doc}}
    case To.Doc{strip} A{argv, redirs, se, head, forget, cmds, env, doc}:
      B{W.No{}, To.Argv{}, A{argv, redirs, se, head, forget, cmds, env, Doc.Wait{w, strip, True{}}}}
    case To.Here{} A{argv, redirs, se, head, forget, cmds, env, doc}:
      B{W.No{}, To.Argv{}, A{argv, redirs, se, head, forget, cmds, env, Doc.Here{w}}}
    case To.Drop{} y:
      B{W.No{}, To.Argv{}, y}

# ( ... ).Path is a path, as the output of the command is. rev: the word, reversed
def path_off(q: Bool, +rev: String) -> String:
  match q:
    case True{}:
      rev
    case False{}:
      +l = Text.low(String.take(rev, 10n))
      Text.pick.s(String.starts_with(l, "htap" ++ SCon{'.', SCon{ran(), ""}}) || String.starts_with(l, "htap.."), String.drop(rev, 5n), Text.pick.s(String.starts_with(l, "emanlluf" ++ SCon{'.', SCon{ran(), ""}}), String.drop(rev, 9n), rev))

# the word in progress ends, if there is one
def fin(b: B, ps: Bool) -> B:
  match b ps:
    case B{W.No{}, x, a} _:
      B{W.No{}, x, a}
    case B{W.In{cur, q}, x, a} False{}:
      put(x, a, String.reverse(cur), q, False{})
    case B{W.In{cur, +q}, x, a} True{}:
      put(x, a, String.reverse(path_off(q, cur)), q, True{})

# e after a command; cd: it can leave the folder in which the shell began
def left(cd: Bool, e: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match cd:
    case True{}:
      var.del(var.del(var.del(e, "PWD"), "pwd"), top())
    case False{}:
      e

# n in vs: the values of a loop
def loop.set(n: String, ws: List<&2, String>, e: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match ws:
    case i <> +vs:
      var.put(e, n, group(vs))
    case Nil{}:
      e

# the names after read
def reads(ws: List<&2, String>, at: Bool, e: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match ws at:
    case Nil{} _:
      e
    case w <> t False{}:
      reads(t, String.eq(w, "read"), e)
    case n <> t True{}:
      reads(t, True{}, var.set(e, n, SCon{item(), ""}))

# at: the word before was for
def loop(ws: List<&2, String>, at: Bool, e: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match ws at:
    case Nil{} _:
      e
    case w <> t False{}:
      loop(t, String.eq(w, "for"), e)
    case n <> t True{}:
      loop.set(n, t, e)

def moves(ws: List<&2, String>, acc: Bool) -> Bool:
  match ws:
    case Nil{}:
      acc
    case w <> t:
      moves(t, acc || Text.elem(Text.low(w), ["cd", "pushd", "sl", "set-location", "push-location"]))

def close.env(ps: Bool, forget: Bool, +argv: List<&2, String>, cs: List<&2, Cmd>, e: List<&2, T.Arg>) -> List<&2, T.Arg>:
  match ps forget:
    case True{} _:
      ps.keep(argv, cs, left(moves(argv, False{}), e))
    case False{} True{}:
      loop(argv, False{}, reads(argv, False{}, e))
    case False{} False{}:
      left(moves(argv, False{}), e)

def takes(d: Doc) -> Bool:
  match d:
    case Doc.Wait{end, strip, own}:
      own
    case _:
      False{}

def here_text(d: Doc) -> String:
  match d:
    case Doc.Here{text}:
      text
    case _:
      ""

def close.doc(d: Doc) -> Doc:
  match d:
    case Doc.Wait{end, strip, own}:
      Doc.Wait{end, strip, False{}}
    case _:
      Doc.No{}

def is_close(x: Sep) -> Bool:
  match x:
    case Sep.Close{}:
      True{}
    case _:
      False{}

def pick.cs(none: Bool, cs: List<&2, Cmd>) -> List<&2, Cmd>:
  match none:
    case True{}:
      []
    case False{}:
      cs

def close(b: B, next: Sep, +ps: Bool) -> B:
  match b:
    case B{w, x, A{argv, redirs, +se, head, forget, +cmds, +env, +doc}}:
      +ws = told(ps, List.reverse(&2, String, argv), env)
      B{W.No{}, To.Argv{}, A{[], [], next, True{}, False{}, Cmd{ws, List.reverse(&2, T.Redir, redirs), se, ps, takes(doc), here_text(doc), env} <> cmds, close.env(ps, forget, ws, pick.cs(is_close(se), cmds), env), close.doc(doc)}}

# the command ends, with the separator x
def end(b: B, x: Sep, +ps: Bool) -> B:
  close(fin(b, ps), x, ps)

# ---------------------------------------------------------------------------
# Modes: where the machine is in the text

type Quote is Data:
  Quote.No{}
  Quote.Sq{}
  Quote.Dq{}

# First: in the first line of a substitution. Doc: after the heredoc in "$(cat <<'D'
# ... D)", the usual form of a long message. It gives this text and does nothing else.
type Line is Data:
  Line.First{}
  Line.More{}
  Line.Doc{}

# $( ... ) or ` ... ` (tick), inside "..." or not (dq). depth: open parentheses.
# raw: its text so far, reversed.
type Sub is Data:
  Sub{dq: Bool, tick: Bool, depth: Nat, q: Quote, raw: String, line: Line}

type Mode is Data:
  Mode.Un{}
  Mode.Esc{}
  Mode.Sq{}
  Mode.Dq{}
  Mode.DqEsc{}
  Mode.Com{}
  Mode.Block{hash: Bool}    # in <# ... #>. hash: after a #
  Mode.Eat{next: Mode}      # the next character is read already
  Mode.Dup{}                # after >&
  Mode.Less{}               # after <<
  Mode.Var{dq: Bool, name: String}
  Mode.Brace{dq: Bool, name: String}
  Mode.Sub{s: Sub}
  Mode.SubDoc{s: Sub, end: String, line: String}
  Mode.Doc{line: String, text: String}
  # in @'...'@ or @"..."@ (dq). at: characters of its end that were read, the
  # newline and the quote
  Mode.Here{dq: Bool, at: Nat}

type St is Data:
  St{m: Mode, b: B}

def pick.m(b: Bool, x: Mode, y: Mode) -> Mode:
  match b:
    case True{}:
      x
    case False{}:
      y

def pick.b(b: Bool, x: B, y: B) -> B:
  match b:
    case True{}:
      x
    case False{}:
      y

def pick.st(b: Bool, x: St, y: St) -> St:
  match b:
    case True{}:
      x
    case False{}:
      y

# ---------------------------------------------------------------------------
# Outside of quotes

def waits(b: B) -> Bool:
  match b:
    case B{w, x, A{argv, redirs, se, head, forget, cmds, env, Doc.Wait{e, s, own}}}:
      True{}
    case _:
      False{}

# after a newline: a heredoc that waits begins
def new_line(+b: B) -> St:
  St{pick.m(waits(b), Mode.Doc{"", ""}, Mode.Un{}), b}

def sub.start(dq: Bool, tick: Bool) -> Mode:
  Mode.Sub{Sub{dq, tick, 0n, Quote.No{}, "", Line.First{}}}

def dollar(n: K, +dq: Bool, +b: B) -> St:
  match n:
    case K.Lp{}:
      St{Mode.Eat{sub.start(dq, False{})}, b}
    case K.Lb{}:
      St{Mode.Eat{Mode.Brace{dq, ""}}, b}
    case K.Sq{}:
      St{pick.m(dq, Mode.Dq{}, Mode.Un{}), pick.b(dq, add(b, '$'), b)}
    case K.Dq{}:
      St{pick.m(dq, Mode.Dq{}, Mode.Un{}), pick.b(dq, add(b, '$'), b)}
    case _:
      St{Mode.Var{dq, ""}, b}

# In a list of PowerShell a space after the comma does not end the word.
def in_list(b: B) -> Bool:
  match b:
    case B{W.In{SCon{c, t}, q}, x, a}:
      Text.is_char(c, 1)
    case _:
      False{}

# a=( starts an array, whose value is not known
def array(b: B) -> B:
  match b:
    case B{W.In{SCon{+c, t}, q}, x, a}:
      B{W.In{pick.w(Text.is_char(c, 61), SCon{c, t}), q}, x, a}
    case y:
      y

# the number of a stream before > or <: digits, or * in PowerShell
def stream.go(s: String, ok: Bool) -> Bool:
  match s:
    case SNil{}:
      ok
    case SCon{+c, t}:
      stream.go(t, ok && (Text.is_digit(c) || Text.is_char(c, 42)))

def is_stream(b: B) -> Bool:
  match b:
    case B{W.In{SCon{c, t}, False{}}, x, a}:
      stream.go(SCon{c, t}, True{})
    case _:
      False{}

def no_stream(b: B) -> B:
  match b:
    case B{w, x, a}:
      B{W.No{}, x, a}

def before_redir(+b: B, ps: Bool) -> B:
  pick.b(is_stream(b), no_stream(b), fin(b, ps))

def greater(n: K, b: B) -> St:
  match n:
    case K.Gt{}:
      St{Mode.Eat{Mode.Un{}}, to(b, To.File{})}
    case K.Bar{}:
      St{Mode.Eat{Mode.Un{}}, to(b, To.File{})}
    case K.Amp{}:
      St{Mode.Eat{Mode.Dup{}}, b}
    case K.Lp{}:
      St{Mode.Eat{sub.start(False{}, False{})}, b}
    case _:
      St{Mode.Un{}, to(b, To.File{})}

def less(n: K, b: B) -> St:
  match n:
    case K.Lt{}:
      St{Mode.Eat{Mode.Less{}}, b}
    case K.Amp{}:
      St{Mode.Eat{Mode.Dup{}}, b}
    case K.Lp{}:
      St{Mode.Eat{sub.start(False{}, False{})}, b}
    case _:
      St{Mode.Un{}, to(b, To.From{})}

# PowerShell calls a program with & in front, also one whose name is quoted.
def called(b: B) -> B:
  match b:
    case B{w, x, A{argv, redirs, se, head, forget, cmds, env, doc}}:
      B{w, x, A{argv, redirs, se, False{}, forget, cmds, env, doc}}

# & before > belongs to the redirect.
def amp(n: K, +ps: Bool, +b: B) -> St:
  match n:
    case K.Amp{}:
      St{Mode.Eat{Mode.Un{}}, end(b, Sep.And{}, ps)}
    case K.Gt{}:
      St{Mode.Un{}, fin(b, ps)}
    case _:
      St{Mode.Un{}, pick.b(ps, called(pick.b(first(b), b, end(b, Sep.Other{}, ps))), end(b, Sep.Other{}, ps))}

def bar(n: K, ps: Bool, b: B) -> St:
  match n:
    case K.Bar{}:
      St{Mode.Eat{Mode.Un{}}, end(b, Sep.Or{}, ps)}
    case K.Amp{}:
      St{Mode.Eat{Mode.Un{}}, end(b, Sep.Pipe{}, ps)}
    case _:
      St{Mode.Un{}, end(b, Sep.Pipe{}, ps)}

def pick.sep(b: Bool, x: Sep, y: Sep) -> Sep:
  match b:
    case True{}:
      x
    case False{}:
      y

def word_of(b: B) -> String:
  match b:
    case B{W.In{cur, q}, x, a}:
      String.reverse(cur)
    case _:
      ""

def last_off(b: B) -> B:
  match b:
    case B{W.In{SCon{c, t}, q}, x, a}:
      B{W.In{t, q}, x, a}
    case y:
      y

# a = can follow: the command has no word before w but the name of a variable, or w is ""
def takes_equals(b: B, w: String) -> Bool:
  match b:
    case B{W.In{cur, False{}}, To.Argv{}, A{Nil{}, redirs, se, head, forget, cmds, env, doc}}:
      ps.sets(w, "=")
    case B{W.No{}, To.Argv{}, a}:
      True{}
    case _:
      False{}

# The = of $name= and $name+= is a word of its own.
def equals(+b: B, +w: String) -> B:
  pick.b(takes_equals(b, w), fin(add(pick.b(String.ends_with(w, "+"), add(fin(last_off(b), True{}), '+'), fin(b, True{})), '='), True{}), add(b, '='))

def at_sign(n: K, +b: B) -> St:
  match n:
    case K.Sq{}:
      St{pick.m(no_word(b), Mode.Eat{Mode.Here{False{}, 0n}}, Mode.Un{}), pick.b(no_word(b), open(b), add(b, '@'))}
    case K.Dq{}:
      St{pick.m(no_word(b), Mode.Eat{Mode.Here{True{}, 0n}}, Mode.Un{}), pick.b(no_word(b), open(b), add(b, '@'))}
    case _:
      St{Mode.Un{}, add(b, '@')}

# What a ( does. Group: a command begins. Value: the output of what stands in it is a word,
# or a part of the word in progress. Args: it holds the arguments of a method.
type Lp is Data:
  Lp.Group{}
  Lp.Value{}
  Lp.Args{}

def pick.lp(b: Bool, x: Lp, y: Lp) -> Lp:
  match b:
    case True{}:
      x
    case False{}:
      y

# a word after which a ( begins a command in PowerShell: if, @, or [type]
def leads(+w: String) -> Bool:
  String.ends_with(w, "]") || Text.elem(Text.low(w), ["", "@", "if", "elseif", "while", "until", "for", "foreach", "switch", "catch", "param", "return", "throw"])

# w: the word in progress, or "". argv: the words before it, reversed. After $name = and
# $name in it is as at the start.
def lp.ps(argv: List<&2, String>, +w: String) -> Lp:
  match argv:
    case Nil{}:
      pick.lp(leads(w), Lp.Group{}, pick.lp(String.contains(w, "."), Lp.Args{}, Lp.Value{}))
    case Con{x, Nil{}}:
      pick.lp(String.is_empty(w) && leads(x), Lp.Group{}, Lp.Value{})
    case Con{+o, Con{n, Nil{}}}:
      pick.lp(ps.sets(n, o) || String.eq(o, "in"), pick.lp(leads(w), Lp.Group{}, pick.lp(String.contains(w, "."), Lp.Args{}, Lp.Value{})), Lp.Value{})
    case _:
      Lp.Value{}

def is_k.lp(k: K) -> Bool:
  match k:
    case K.Lp{}:
      True{}
    case _:
      False{}

def args_of(b: B) -> List<&2, String>:
  match b:
    case B{w, x, A{argv, redirs, se, head, forget, cmds, env, doc}}:
      argv

# (( ... )) of bash is read as $(( ... ))
def lp.of(ps: Bool, n: K, +b: B) -> Lp:
  match ps:
    case True{}:
      lp.ps(args_of(b), word_of(b))
    case False{}:
      pick.lp(no_word(b) && is_k.lp(n), Lp.Value{}, Lp.Group{})

def left_paren(l: Lp, +b: B, +ps: Bool) -> St:
  match l:
    case Lp.Group{}:
      St{Mode.Un{}, end(array(b), pick.sep(ps, Sep.Other{}, Sep.Open{}), ps)}
    case Lp.Value{}:
      St{sub.start(False{}, False{}), pick.b(List.is_empty(&2, String, args_of(b)), fin(b, ps), pick.b(ps && String.eq(word_of(b), "@"), no_stream(b), b))}
    case Lp.Args{}:
      St{Mode.Un{}, fin(b, ps)}

def is_k.hash(k: K) -> Bool:
  match k:
    case K.Hash{}:
      True{}
    case _:
      False{}

# <# begins a comment
def less_ps(comment: Bool, b: B) -> St:
  match comment:
    case True{}:
      St{Mode.Block{False{}}, b}
    case False{}:
      St{Mode.Un{}, add(b, '<')}

def lt(ps: Bool, n: K, +b: B) -> St:
  match ps:
    case True{}:
      less_ps(is_k.hash(n) && no_word(b), b)
    case False{}:
      less(n, before_redir(b, ps))

def pick.block(b: Bool, x: Block, y: Block) -> Block:
  match b:
    case True{}:
      x
    case False{}:
      y

# what a { behind the words argv begins
def block_of.k(argv: List<&2, String>, acc: String) -> Block:
  match argv:
    case Nil{}:
      +n = Text.low(acc)
      pick.block(Text.elem(n, ["foreach-object", "foreach", "%"]), Block.Each{}, pick.block(Text.elem(n, ["where-object", "where", "?", "sort-object", "sort"]), Block.Keeps{}, Block.Plain{}))
    case w <> t:
      block_of.k(t, w)

def block_of(b: B) -> Block:
  match b:
    case B{w, x, A{Nil{}, redirs, se, head, forget, Con{Cmd{Con{q, Nil{}}, _, _, _, _, _, _}, Con{Cmd{Con{i, Nil{}}, _, _, _, _, _, _}, t}}, env, doc}}:
      pick.block(String.eq(q, SCon{Path.hole(), ""}) && String.eq(Text.low(i), "if"), Block.Sure{}, Block.Plain{})
    case B{w, x, A{argv, redirs, se, head, forget, cmds, env, doc}}:
      block_of.k(argv, "")

# name() of bash came before, and its { can stand on the next line
def defines(b: B) -> Bool:
  match b:
    case B{W.No{}, x, A{Nil{}, redirs, Sep.Close{}, head, forget, Con{Cmd{Nil{}, rs, Sep.Open{}, ps, takes, doc, env}, t}, e, d}}:
      True{}
    case _:
      False{}

def un(k: K, +b: B, +c: Char, n: K, +ps: Bool) -> St:
  match k:
    case K.Other{}:
      St{Mode.Un{}, add(b, c)}
    case K.Sp{}:
      St{Mode.Un{}, pick.b(in_list(b), b, fin(b, ps))}
    case K.Nl{}:
      pick.st(defines(b), St{Mode.Un{}, b}, new_line(end(b, Sep.Other{}, ps)))
    case K.Semi{}:
      St{Mode.Un{}, end(b, Sep.Other{}, ps)}
    case K.Amp{}:
      amp(n, ps, b)
    case K.Bar{}:
      bar(n, ps, b)
    case K.Lt{}:
      lt(ps, n, b)
    case K.Gt{}:
      greater(n, before_redir(b, ps))
    case K.Lp{}:
      left_paren(lp.of(ps, n, b), b, ps)
    case K.Rp{}:
      St{Mode.Un{}, end(b, Sep.Close{}, ps)}
    case K.Lb{}:
      St{Mode.Un{}, pick.b(ps, end(b, Sep.Begin{block_of(fin(b, ps))}, ps), add(b, c))}
    case K.Rb{}:
      St{Mode.Un{}, pick.b(ps, end(b, Sep.End{}, ps), add(b, c))}
    case K.Sq{}:
      St{Mode.Sq{}, open(b)}
    case K.Dq{}:
      St{Mode.Dq{}, open(b)}
    case K.Esc{}:
      St{Mode.Esc{}, b}
    case K.Tick{}:
      St{sub.start(False{}, True{}), b}
    case K.Dollar{}:
      dollar(n, False{}, b)
    case K.Hash{}:
      St{pick.m(no_word(b), Mode.Com{}, Mode.Un{}), pick.b(no_word(b), b, add(b, c))}
    case K.At{}:
      at_sign(n, b)
    case K.Comma{}:
      St{Mode.Un{}, add(b, comma())}
    case K.Eq{}:
      St{Mode.Un{}, equals(b, word_of(b))}

    case K.End{}:
      St{Mode.Un{}, b}

# ---------------------------------------------------------------------------
# In "...", and in '...'. In PowerShell the quote twice is the quote itself.

def is_k.dq(k: K) -> Bool:
  match k:
    case K.Dq{}:
      True{}
    case _:
      False{}

def is_k.sq(k: K) -> Bool:
  match k:
    case K.Sq{}:
      True{}
    case _:
      False{}

def twice(b: Bool, x: B, c: Char, m: Mode) -> St:
  match b:
    case True{}:
      St{Mode.Eat{m}, add(x, c)}
    case False{}:
      St{Mode.Un{}, x}

def dq(k: K, b: B, +c: Char, n: K, +ps: Bool) -> St:
  match k:
    case K.Dq{}:
      twice(ps && is_k.dq(n), b, c, Mode.Dq{})
    case K.Esc{}:
      St{Mode.DqEsc{}, b}
    case K.Tick{}:
      St{sub.start(True{}, True{}), b}
    case K.Dollar{}:
      dollar(n, True{}, b)
    case _:
      St{Mode.Dq{}, quoted(b, c, ps)}

def sq(k: K, b: B, c: Char, n: K, +ps: Bool) -> St:
  match k:
    case K.Sq{}:
      twice(ps && is_k.sq(n), b, c, Mode.Sq{})
    case _:
      St{Mode.Sq{}, quoted(b, c, ps)}

# \ and the newline after it are nothing
def esc(k: K, b: B, c: Char, ps: Bool) -> B:
  match k:
    case K.Nl{}:
      b
    case _:
      quoted(b, c, ps)

# in "..." of bash, \ stays before a character that needs none
def dq_esc(ps: Bool, k: K, b: B, +c: Char) -> B:
  match ps k:
    case True{} _:
      add(b, c)
    case False{} K.Nl{}:
      b
    case False{} K.Dq{}:
      add(b, c)
    case False{} K.Esc{}:
      add(b, c)
    case False{} K.Dollar{}:
      add(b, c)
    case False{} K.Tick{}:
      add(b, c)
    case False{} _:
      add(add(b, '\\'), c)

# ---------------------------------------------------------------------------
# $name and ${name}

def base(in_dq: Bool, b: B, k: K, +c: Char, n: K, +ps: Bool) -> St:
  match in_dq:
    case True{}:
      dq(k, b, c, n, ps)
    case False{}:
      un(k, b, c, n, ps)

def blank.go(s: String, acc: Bool) -> Bool:
  match s:
    case SNil{}:
      acc
    case SCon{+c, t}:
      blank.go(t, acc || Text.is_char(c, 32) || Text.is_char(c, 9) || Text.is_char(c, 10))

def one_word(+v: String) -> Bool:
  Bool.not(blank.go(v, String.is_empty(v)))

# v holds no mark: it is known as a whole
def unmarked(v: String, acc: Bool) -> Bool:
  match v:
    case SNil{}:
      acc
    case SCon{Chr{x}, t}:
      unmarked(t, acc && U32.is_lt(7, x))

def spread.k(blank: Bool, c: Char, b: B) -> B:
  match blank:
    case True{}:
      fin(b, False{})
    case False{}:
      add(b, c)

# bash cuts a value without quotes at its spaces
def spread(v: String, b: B) -> B:
  match v:
    case SNil{}:
      b
    case SCon{+c, t}:
      spread(t, spread.k(Text.is_char(c, 32) || Text.is_char(c, 9) || Text.is_char(c, 10), c, b))

def use.k(ok: Bool, whole: Bool, v: String, b: B) -> B:
  match ok whole:
    case True{} _:
      adds(b, v)
    case False{} True{}:
      spread(v, b)
    case False{} False{}:
      add(b, Path.hole())

def use(m: Maybe<&2, String>, whole: Bool, b: B) -> B:
  match m:
    case Some{+v}:
      use.k(whole || one_word(still(v)), unmarked(v, True{}), v, b)
    case None{}:
      add(b, Path.hole())

# lit: the name of a variable that PowerShell sets here stays as it is. dot: a part
# of the value is asked for ($x[0]). In PowerShell the value is data, as a quoted text is.
def named.k(lit: Bool, dot: Bool, +n: String, whole: Bool, +ps: Bool, home: String, +b: B) -> B:
  match lit dot:
    case True{} _:
      adds(b, SCon{'$', n})
    case False{} True{}:
      add(b, Path.hole())
    case False{} False{}:
      use(var.look(ps, env_of(b), n, home), whole, pick.b(ps && no_word(b), open(b), b))

# the variable name (reversed) ends before the character c
def named(+ps: Bool, name: String, +in_dq: Bool, +c: Char, home: String, +b: B) -> B:
  named.k(ps && Bool.not(in_dq) && first(b), ps && Bool.not(in_dq) && Text.is_char(c, 91), var.key(ps, String.reverse(name)), in_dq || ps, ps, home, b)

# $? $1 $@ and their like
def is_special(+c: Char) -> Bool:
  Text.is_digit(c) || Text.is_char(c, 63) || Text.is_char(c, 33) || Text.is_char(c, 35) || Text.is_char(c, 36) || Text.is_char(c, 64) || Text.is_char(c, 42) || Text.is_char(c, 45)

def var.k(more: Bool, none: Bool, special: Bool, name: String, +in_dq: Bool, k: K, +b: B, +c: Char, n: K, +ps: Bool, home: String) -> St:
  match more none special:
    case True{} _ _:
      St{Mode.Var{in_dq, SCon{c, name}}, b}
    case False{} True{} True{}:
      St{pick.m(in_dq, Mode.Dq{}, Mode.Un{}), add(b, Path.hole())}
    case False{} True{} False{}:
      base(in_dq, add(b, '$'), k, c, n, ps)
    case False{} False{} _:
      base(in_dq, named(ps, name, in_dq, c, home, b), k, c, n, ps)

# The name of PowerShell holds the property that is asked for: x.FullName
def var(+name: String, +in_dq: Bool, k: K, b: B, +c: Char, n: K, +ps: Bool, home: String) -> St:
  var.k(Text.is_letter(c) || (Bool.not(String.is_empty(name)) && (Text.is_digit(c) || (ps && Bool.not(in_dq) && Text.is_char(c, 46)))) || (ps && Text.is_char(c, 58)), String.is_empty(name), is_special(c), name, in_dq, k, b, c, n, ps, home)

def name_head(s: String) -> Bool:
  match s:
    case SNil{}:
      False{}
    case SCon{+c, t}:
      Text.is_letter(c) || Text.is_digit(c)

# the name at the start of s, and what comes after it
def brace.cut(s: String, in: Bool, acc: String) -> Text.Cut:
  match s in:
    case SCon{c, +t} True{}:
      brace.cut(t, name_head(t), SCon{c, acc})
    case r _:
      Text.Cut{String.reverse(acc), r, True{}}

def slash_off(+v: String) -> String:
  Text.pick.s(String.ends_with(v, "/"), String.reverse(rest(String.reverse(v))), v)

# op: what comes after the name. :? ? :- and - do nothing to a value that is not empty.
def brace.k(m: Maybe<&2, String>, +op: String) -> Maybe<&2, String>:
  match m:
    case None{}:
      None{}
    case Some{+v}:
      Text.pick.m(String.is_empty(op), Some{v}, Text.pick.m(String.eq(op, "%/"), Some{slash_off(v)},
        Text.pick.m(Bool.not(String.is_empty(v)) && (String.starts_with(op, ":?") || String.starts_with(op, "?") || String.starts_with(op, ":-") || String.starts_with(op, "-")), Some{v}, None{})))

def brace.value(ps: Bool, +name: String, +c: Text.Cut, e: List<&2, T.Arg>, home: String) -> Maybe<&2, String>:
  match ps:
    case True{}:
      var.look(True{}, e, Text.low(name), home)
    case False{}:
      brace.k(var.look(False{}, e, Text.head(c), home), Text.tail(c))
def brace(k: K, name: String, +in_dq: Bool, +b: B, c: Char, +ps: Bool, home: String) -> St:
  match k:
    case K.Rb{}:
      +n = String.reverse(name)
      St{pick.m(in_dq, Mode.Dq{}, Mode.Un{}), use(brace.value(ps, n, brace.cut(n, name_head(n), ""), env_of(b), home), in_dq || ps, b)}
    case _:
      St{Mode.Brace{in_dq, SCon{c, name}}, b}

# ---------------------------------------------------------------------------
# $( ... ) and ` ... `: the text of the command stays in the word, unless it has a value
# like a variable.

def sub.value(m: Maybe<&2, String>, in_dq: Bool, raw: String, b: B) -> B:
  match m:
    case Some{v}:
      use(Some{v}, in_dq, b)
    case None{}:
      add(adds(add(b, ran()), raw), ran())

def sub.close(s: Sub, +b: B, +ps: Bool, home: String) -> St:
  match s:
    case Sub{in_dq, tick, depth, q, raw, Line.Doc{}}:
      St{pick.m(in_dq, Mode.Dq{}, Mode.Un{}), b}
    case Sub{+in_dq, tick, depth, q, raw, line}:
      +text = String.reverse(raw)
      St{pick.m(in_dq, Mode.Dq{}, Mode.Un{}), sub.value(var.look(ps, env_of(b), var.key(ps, text), home), in_dq || ps, text, b)}

# the end word in the rest of cat <<'D': without quotes, blanks and the - of <<-
def doc_word(s: String, +acc: String) -> String:
  match s:
    case SNil{}:
      String.reverse(acc)
    case SCon{+c, t}:
      doc_word(t, Text.pick.s(Text.is_char(c, 39) || Text.is_char(c, 34) || Text.is_char(c, 92) || Text.is_char(c, 32) || (String.is_empty(acc) && Text.is_char(c, 45)), acc, SCon{c, acc}))

def sub.line.k(doc: Bool, +text: String, in_dq: Bool, tick: Bool, depth: Nat, raw: String) -> Mode:
  match doc:
    case True{}:
      Mode.SubDoc{Sub{in_dq, tick, depth, Quote.No{}, "", Line.Doc{}}, doc_word(String.drop(text, 6n), ""), ""}
    case False{}:
      Mode.Sub{Sub{in_dq, tick, depth, Quote.No{}, SCon{Chr{10}, raw}, Line.More{}}}

# a newline in it
def sub.line(s: Sub) -> Mode:
  match s:
    case Sub{in_dq, tick, depth, q, +raw, Line.First{}}:
      +text = String.reverse(raw)
      sub.line.k(String.starts_with(text, "cat <<"), text, in_dq, tick, depth, raw)
    case Sub{in_dq, tick, depth, q, raw, line}:
      Mode.Sub{Sub{in_dq, tick, depth, q, SCon{Chr{10}, raw}, line}}

def sub.push(s: Sub, c: Char) -> Sub:
  match s:
    case Sub{in_dq, tick, depth, q, raw, line}:
      Sub{in_dq, tick, depth, q, SCon{c, raw}, line}

def sub.quote(s: Sub, x: Quote) -> Sub:
  match s:
    case Sub{in_dq, tick, depth, q, raw, line}:
      Sub{in_dq, tick, depth, x, raw, line}

def sub.deeper(s: Sub) -> Sub:
  match s:
    case Sub{in_dq, tick, depth, q, raw, line}:
      Sub{in_dq, tick, 1n+depth, q, raw, line}

def sub.tick(s: Sub) -> Bool:
  match s:
    case Sub{in_dq, tick, depth, q, raw, line}:
      tick

def sub.paren(s: Sub, b: B, ps: Bool, home: String) -> St:
  match s:
    case Sub{in_dq, True{}, depth, q, raw, line}:
      St{Mode.Sub{Sub{in_dq, True{}, depth, q, SCon{')', raw}, line}}, b}
    case Sub{in_dq, False{}, 0n, q, raw, line}:
      sub.close(Sub{in_dq, False{}, 0n, q, raw, line}, b, ps, home)
    case Sub{in_dq, False{}, 1n+depth, q, raw, line}:
      St{Mode.Sub{Sub{in_dq, False{}, depth, q, SCon{')', raw}, line}}, b}

def sub.plain(k: K, +s: Sub, +b: B, +c: Char, ps: Bool, home: String) -> St:
  match k:
    case K.Nl{}:
      St{sub.line(s), b}
    case K.Rp{}:
      sub.paren(s, b, ps, home)
    case K.Lp{}:
      St{Mode.Sub{sub.deeper(sub.push(s, c))}, b}
    case K.Sq{}:
      St{Mode.Sub{sub.quote(sub.push(s, c), Quote.Sq{})}, b}
    case K.Dq{}:
      St{Mode.Sub{sub.quote(sub.push(s, c), Quote.Dq{})}, b}
    case K.Esc{}:
      St{Mode.Eat{Mode.Sub{sub.push(s, c)}}, b}
    case K.Tick{}:
      pick.st(sub.tick(s), sub.close(s, b, ps, home), St{Mode.Sub{sub.push(s, c)}, b})
    case _:
      St{Mode.Sub{sub.push(s, c)}, b}

def sub.sq(k: K, s: Sub, b: B, c: Char) -> St:
  match k:
    case K.Sq{}:
      St{Mode.Sub{sub.quote(sub.push(s, c), Quote.No{})}, b}
    case _:
      St{Mode.Sub{sub.push(s, c)}, b}

def sub.dq(k: K, s: Sub, b: B, c: Char) -> St:
  match k:
    case K.Dq{}:
      St{Mode.Sub{sub.quote(sub.push(s, c), Quote.No{})}, b}
    case K.Esc{}:
      St{Mode.Eat{Mode.Sub{sub.push(s, c)}}, b}
    case _:
      St{Mode.Sub{sub.push(s, c)}, b}

def sub.q(s: Sub) -> Quote:
  match s:
    case Sub{in_dq, tick, depth, q, raw, line}:
      q

def sub(q: Quote, k: K, s: Sub, b: B, c: Char, ps: Bool, home: String) -> St:
  match q:
    case Quote.No{}:
      sub.plain(k, s, b, c, ps, home)
    case Quote.Sq{}:
      sub.sq(k, s, b, c)
    case Quote.Dq{}:
      sub.dq(k, s, b, c)

# ---------------------------------------------------------------------------
# Heredocs and here-strings

def sub_doc(k: K, +s: Sub, +end: String, line: String, b: B, +c: Char) -> St:
  match k:
    case K.Nl{}:
      St{pick.m(String.eq(String.reverse(line), end), Mode.Sub{s}, Mode.SubDoc{s, end, ""}), add(b, c)}
    case _:
      St{Mode.SubDoc{s, end, SCon{c, line}}, add(b, c)}

def tabs_off(s: String, tab: Bool) -> String:
  match s tab:
    case SCon{c, +t} True{}:
      tabs_off(t, Text.head_is(t, 9))
    case t _:
      t

def cut_tabs(strip: Bool, +line: String) -> String:
  match strip:
    case True{}:
      tabs_off(line, Text.head_is(line, 9))
    case False{}:
      line

# the last command with a << gets the text
def give(cmds: List<&2, Cmd>, text: String, over: List<&2, Cmd>) -> List<&2, Cmd>:
  match cmds:
    case Nil{}:
      List.reverse(&2, Cmd, over)
    case Cmd{argv, redirs, se, ps, True{}, doc, env} <> t:
      List.reverse.go(&2, Cmd, over, Cmd{argv, redirs, se, ps, True{}, text, env} <> t)
    case Cmd{argv, redirs, se, ps, False{}, doc, env} <> t:
      give(t, text, Cmd{argv, redirs, se, ps, False{}, doc, env} <> over)

def got_doc(b: B, text: String) -> B:
  match b:
    case B{w, x, A{argv, redirs, se, head, forget, cmds, env, doc}}:
      B{w, x, A{argv, redirs, se, head, forget, give(cmds, text, []), env, Doc.No{}}}

def ends(line: String, d: Doc) -> Bool:
  match d:
    case Doc.Wait{end, strip, own}:
      String.eq(cut_tabs(strip, line), end)
    case _:
      True{}

def doc_of(b: B) -> Doc:
  match b:
    case B{w, x, A{argv, redirs, se, head, forget, cmds, env, doc}}:
      doc

def doc_line(end: Bool, b: B, text: String) -> St:
  match end:
    case True{}:
      St{Mode.Un{}, got_doc(b, String.reverse(text))}
    case False{}:
      St{Mode.Doc{"", SCon{Chr{10}, text}}, b}

def doc(k: K, line: String, text: String, +b: B, +c: Char) -> St:
  match k:
    case K.Nl{}:
      doc_line(ends(String.reverse(line), doc_of(b)), b, text)
    case _:
      St{Mode.Doc{SCon{c, line}, SCon{c, text}}, b}

def here.at(k: K, dbl: Bool, at: Nat) -> Nat:
  match k dbl at:
    case K.Nl{} _ _:
      1n
    case K.Sq{} False{} 1n:
      2n
    case K.Dq{} True{} 1n:
      2n
    case _ _ _:
      0n

def here(done: Bool, k: K, +dbl: Bool, at: Nat, b: B, c: Char) -> St:
  match done:
    case True{}:
      St{Mode.Un{}, b}
    case False{}:
      St{Mode.Here{dbl, here.at(k, dbl, at)}, add(b, c)}

# ---------------------------------------------------------------------------
# After >& and after <<

# >&1 and >&- lead to a stream that is open already; >&file is a file
def dup(num: Bool, k: K, b: B, +c: Char, n: K, ps: Bool) -> St:
  match num:
    case True{}:
      St{Mode.Un{}, add(to(b, To.Drop{}), c)}
    case False{}:
      un(k, to(b, To.File{}), c, n, ps)

# <<< and a word, <<- and an end word, << and an end word
def less2(third: Bool, dash: Bool, k: K, b: B, +c: Char, n: K, ps: Bool) -> St:
  match third dash:
    case True{} _:
      St{Mode.Un{}, to(b, To.Here{})}
    case False{} True{}:
      St{Mode.Un{}, to(b, To.Doc{True{}})}
    case False{} False{}:
      un(k, to(b, To.Doc{False{}}), c, n, ps)

# ---------------------------------------------------------------------------
# The loop

def com(k: K, b: B, ps: Bool) -> St:
  match k:
    case K.Nl{}:
      new_line(end(b, Sep.Other{}, ps))
    case _:
      St{Mode.Com{}, b}

def block(end: Bool, c: Char, b: B) -> St:
  match end:
    case True{}:
      St{Mode.Un{}, b}
    case False{}:
      St{Mode.Block{Text.is_char(c, 35)}, b}

def step(st: St, +k: K, +c: Char, n: K, +ps: Bool, home: String) -> St:
  match st:
    case St{Mode.Un{}, b}:
      un(k, b, c, n, ps)
    case St{Mode.Esc{}, b}:
      St{Mode.Un{}, esc(k, b, c, ps)}
    case St{Mode.Sq{}, b}:
      sq(k, b, c, n, ps)
    case St{Mode.Dq{}, b}:
      dq(k, b, c, n, ps)
    case St{Mode.DqEsc{}, b}:
      St{Mode.Dq{}, dq_esc(ps, k, b, c)}
    case St{Mode.Com{}, b}:
      com(k, b, ps)
    case St{Mode.Block{hash}, b}:
      block(hash && Text.is_char(c, 62), c, b)
    case St{Mode.Eat{m}, b}:
      St{m, b}
    case St{Mode.Dup{}, b}:
      dup(Text.is_digit(c) || Text.is_char(c, 45), k, b, c, n, ps)
    case St{Mode.Less{}, b}:
      less2(Text.is_char(c, 60), Text.is_char(c, 45), k, b, c, n, ps)
    case St{Mode.Var{in_dq, name}, b}:
      var(name, in_dq, k, b, c, n, ps, home)
    case St{Mode.Brace{in_dq, name}, b}:
      brace(k, name, in_dq, b, c, ps, home)
    case St{Mode.Sub{+s}, b}:
      sub(sub.q(s), k, s, b, c, ps, home)
    case St{Mode.SubDoc{s, end, line}, b}:
      sub_doc(k, s, end, line, b, c)
    case St{Mode.Doc{line, text}, b}:
      doc(k, line, text, b, c)
    case St{Mode.Here{dbl, +at}, b}:
      here(Nat.is_eq(at, 2n) && Text.is_char(c, 64), k, dbl, at, b, c)

def go(s: String, k: K, st: St, +ps: Bool, +home: String) -> St:
  match s:
    case SNil{}:
      st
    case SCon{c, +t}:
      +n = k.head(ps, t)
      go(t, n, step(st, k, c, n, ps, home), ps, home)

def cmds_of(b: B) -> List<&2, Cmd>:
  match b:
    case B{w, x, A{argv, redirs, se, head, forget, cmds, env, doc}}:
      List.reverse(&2, Cmd, cmds)

def all(b: B, ps: Bool) -> Maybe<&2, List<&2, Cmd>>:
  Some{cmds_of(end(b, Sep.Other{}, ps))}

# None in the middle of a quote or a substitution
def finish(st: St, +ps: Bool, home: String) -> Maybe<&2, List<&2, Cmd>>:
  match st:
    case St{Mode.Un{}, b}:
      all(b, ps)
    case St{Mode.Esc{}, b}:
      all(b, ps)
    case St{Mode.Com{}, b}:
      all(b, ps)
    case St{Mode.Eat{m}, b}:
      all(b, ps)
    case St{Mode.Dup{}, b}:
      all(b, ps)
    case St{Mode.Less{}, b}:
      all(b, ps)
    case St{Mode.Doc{line, text}, b}:
      all(got_doc(b, String.reverse(text)), ps)
    case St{Mode.Var{False{}, name}, b}:
      all(named(ps, name, False{}, ' ', home, b), ps)
    case _:
      None{}

# the commands in the text s. env: the variables that have a value before it
def commands(+ps: Bool, env: List<&2, T.Arg>, +home: String, +s: String) -> Maybe<&2, List<&2, Cmd>>:
  finish(go(s, k.head(ps, s), St{Mode.Un{}, start(env)}, ps, home), ps, home)
