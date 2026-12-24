# bend-guard: what to do with one protected path after a call. A version of a
# path is Some{stamp}, or None when there is no such file. Laws: laws/repair/.

import Base

type Step is Data:
  Keep{}
  PutBack{stamp: String}
  TakeAway{}

# The same version: the same stamp, or no file both times.
def same(a: Maybe<&2, String>, b: Maybe<&2, String>) -> Bool:
  match a b:
    case None{} None{}:
      True{}
    case None{} Some{y}:
      False{}
    case Some{x} None{}:
      False{}
    case Some{x} Some{y}:
      String.eq(x, y)

# From n to t. What stands there is kept before it is overwritten or removed.
def steps.mend(t: Maybe<&2, String>, n: Maybe<&2, String>) -> List<&2, Step>:
  match t n:
    case None{} None{}:
      []
    case None{} Some{y}:
      [Keep{}, TakeAway{}]
    case Some{x} None{}:
      [PutBack{x}]
    case Some{x} Some{y}:
      [Keep{}, PutBack{x}]

def steps.if(leave: Bool, t: Maybe<&2, String>, n: Maybe<&2, String>) -> List<&2, Step>:
  match leave:
    case True{}:
      []
    case False{}:
      steps.mend(t, n)

# t: the approved version, b: the one before the call, n: the one after it.
def steps(+t: Maybe<&2, String>, b: Maybe<&2, String>, +n: Maybe<&2, String>) -> List<&2, Step>:
  steps.if(Bool.or(same(n, t), same(n, b)), t, n)

# What stands at the path after the steps, when n stood there before them.
def apply(xs: List<&2, Step>, n: Maybe<&2, String>) -> Maybe<&2, String>:
  match xs:
    case Nil{}:
      n
    case Keep{} <> r:
      apply(r, n)
    case PutBack{x} <> r:
      apply(r, Some{x})
    case TakeAway{} <> r:
      apply(r, None{})

# No PutBack or TakeAway stands before the first Keep.
def kept(xs: List<&2, Step>) -> Bool:
  match xs:
    case Nil{}:
      True{}
    case Keep{} <> r:
      True{}
    case PutBack{x} <> r:
      False{}
    case TakeAway{} <> r:
      False{}
