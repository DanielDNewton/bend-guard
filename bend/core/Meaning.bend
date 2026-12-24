# bend-guard: questions about what a call does. Of a call that was not understood
# in full, only the understood parts count.

import Base
import ./Types.bend as T
import ./Path.bend as Path

def is_unknown(m: T.Meaning) -> Bool:
  match m:
    case T.Known{xs}:
      False{}
    case T.Unknown{why, xs}:
      True{}

def actions(m: T.Meaning) -> List<&2, T.Action>:
  match m:
    case T.Known{xs}:
      xs
    case T.Unknown{why, xs}:
      xs

# a changes p: it writes, deletes or makes exactly p, or it writes, deletes or
# moves a folder that p is in
def changes.one(a: T.Action, p: T.Path) -> Bool:
  match a:
    case T.Write{q}:
      Path.eq(p, q)
    case T.Print{q}:
      Path.eq(p, q)
    case T.Delete{q}:
      Path.eq(p, q)
    case T.MakeDir{q}:
      Path.eq(p, q)
    case T.WriteTree{q}:
      Path.under(p, q)
    case T.DeleteTree{q}:
      Path.under(p, q)
    case T.MoveFrom{q}:
      Path.under(p, q)
    case _:
      False{}

def changes.list(xs: List<&2, T.Action>, +p: T.Path) -> Bool:
  match xs:
    case Nil{}:
      False{}
    case a <> t:
      Bool.or(changes.one(a, p), changes.list(t, p))

def changes(m: T.Meaning, +p: T.Path) -> Bool:
  changes.list(actions(m), p)

# a writes p itself, by hand
def writes.one(a: T.Action, p: T.Path) -> Bool:
  match a:
    case T.Write{q}:
      Path.eq(p, q)
    case T.WriteTree{q}:
      Path.eq(p, q)
    case _:
      False{}

def writes.list(xs: List<&2, T.Action>, +p: T.Path) -> Bool:
  match xs:
    case Nil{}:
      False{}
    case a <> t:
      Bool.or(writes.one(a, p), writes.list(t, p))

def writes(m: T.Meaning, +p: T.Path) -> Bool:
  writes.list(actions(m), p)

# a reads p itself: the file p, or the folder p with everything in it
def reads.one(a: T.Action, p: T.Path) -> Bool:
  match a:
    case T.Read{q}:
      Path.eq(p, q)
    case T.ReadTree{q}:
      Path.eq(p, q)
    case _:
      False{}

def reads.list(xs: List<&2, T.Action>, +p: T.Path) -> Bool:
  match xs:
    case Nil{}:
      False{}
    case a <> t:
      Bool.or(reads.one(a, p), reads.list(t, p))

def reads(m: T.Meaning, +p: T.Path) -> Bool:
  reads.list(actions(m), p)
