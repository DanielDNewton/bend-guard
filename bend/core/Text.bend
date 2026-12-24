# bend-guard: small helpers for characters, texts and lists of texts. A word can have
# many thousand characters and a command as many words, so what goes through them is a
# loop.

import Base

def pick.s(b: Bool, x: String, y: String) -> String:
  match b:
    case True{}:
      x
    case False{}:
      y

def pick.l(b: Bool, x: List<&2, String>, y: List<&2, String>) -> List<&2, String>:
  match b:
    case True{}:
      x
    case False{}:
      y

def pick.c(b: Bool, x: Char, y: Char) -> Char:
  match b:
    case True{}:
      x
    case False{}:
      y

def pick.m(b: Bool, x: Maybe<&2, String>, y: Maybe<&2, String>) -> Maybe<&2, String>:
  match b:
    case True{}:
      x
    case False{}:
      y

def pick.n(b: Bool, x: Nat, y: Nat) -> Nat:
  match b:
    case True{}:
      x
    case False{}:
      y

def is_char(c: Char, x: U32) -> Bool:
  match c:
    case Chr{y}:
      U32.is_eq(x, y)

def is_digit(c: Char) -> Bool:
  match c:
    case Chr{+x}:
      U32.is_lt(47, x) && U32.is_lt(x, 58)

# a letter or _
def is_letter(c: Char) -> Bool:
  match c:
    case Chr{+x}:
      (U32.is_lt(64, x) && U32.is_lt(x, 91)) || (U32.is_lt(96, x) && U32.is_lt(x, 123)) || U32.is_eq(x, 95)

# s begins with the character of code x
def head_is(s: String, x: U32) -> Bool:
  match s:
    case SNil{}:
      False{}
    case SCon{c, t}:
      is_char(c, x)

def has_char.go(s: String, +c: Char, acc: Bool) -> Bool:
  match s:
    case SNil{}:
      acc
    case SCon{x, t}:
      has_char.go(t, c, acc || Char.is_eq(x, c))

def has_char(s: String, c: Char) -> Bool:
  has_char.go(s, c, False{})

def has_any.go(s: String, +cs: String, acc: Bool) -> Bool:
  match s:
    case SNil{}:
      acc
    case SCon{c, t}:
      has_any.go(t, cs, acc || has_char(cs, c))

# some character of cs is in s
def has_any(s: String, cs: String) -> Bool:
  has_any.go(s, cs, False{})

# a text at its first character of code x; has: there is one
type Cut is Data:
  Cut{head: String, tail: String, has: Bool}

def head(c: Cut) -> String:
  match c:
    case Cut{h, t, has}:
      h

def tail(c: Cut) -> String:
  match c:
    case Cut{h, t, has}:
      t

def cut.go(s: String, at: Bool, +x: U32, acc: String) -> Cut:
  match s at:
    case SNil{} _:
      Cut{String.reverse(acc), "", False{}}
    case SCon{c, t} True{}:
      Cut{String.reverse(acc), t, True{}}
    case SCon{c, +t} False{}:
      cut.go(t, head_is(t, x), x, SCon{c, acc})

def cut(+s: String, +x: U32) -> Cut:
  cut.go(s, head_is(s, x), x, "")

# s in lower case
def low.go(s: String, acc: String) -> String:
  match s:
    case SNil{}:
      String.reverse(acc)
    case SCon{c, t}:
      low.go(t, SCon{Char.to_lower(c), acc})

def low(s: String) -> String:
  low.go(s, "")

# a and b are equal. ok: they were so far. (The tables are read with it; String.eq makes a
# value for each character.)
def same(a: String, b: String, ok: Bool) -> Bool:
  match a b ok:
    case _ _ False{}:
      False{}
    case SNil{} SNil{} True{}:
      True{}
    case SCon{x, at} SCon{y, bt} True{}:
      same(at, bt, Char.is_eq(x, y))
    case _ _ True{}:
      False{}

def elem.go(xs: List<&2, String>, +x: String, hit: Bool) -> Bool:
  match xs hit:
    case _ True{}:
      True{}
    case Nil{} False{}:
      False{}
    case h <> t False{}:
      elem.go(t, x, same(x, h, True{}))

def elem(x: String, xs: List<&2, String>) -> Bool:
  elem.go(xs, x, False{})

# the texts with a space between them
def spaced.go(xs: List<&2, String>, acc: String) -> String:
  match xs:
    case Nil{}:
      String.reverse(acc)
    case x <> t:
      spaced.go(t, String.reverse.go(x, SCon{' ', acc}))

def spaced(xs: List<&2, String>) -> String:
  match xs:
    case Nil{}:
      ""
    case x <> t:
      spaced.go(t, String.reverse(x))

# xs without its first n texts
def drop(xs: List<&2, String>, n: Nat) -> List<&2, String>:
  match xs n:
    case Nil{} _:
      []
    case x <> t 0n:
      x <> t
    case x <> t 1n+k:
      drop(t, k)
