# bend-guard: from a call to its meaning and to the answer.

import Base
import ./Types.bend as T
import ./Verdict.bend as Verdict
import ./Meaning.bend as Meaning
import ./Call.bend as Call
import ./Guard.bend as Guard
import ./Model.bend as Model
import ./ModelTools.bend as ModelTools

def as_many(xs: List<&2, T.Action>, ys: List<&2, T.Action>) -> Bool:
  match xs ys:
    case Nil{} Nil{}:
      True{}
    case x <> xt y <> yt:
      as_many(xt, yt)
    case _ _:
      False{}

# m: what the call does if no cd fails. n: all that it can do, which has more actions if a cd
# can fail
def apart(ps: Bool, +m: T.Meaning, +n: T.Meaning) -> T.Meaning:
  Model.pick(as_many(Meaning.actions(m), Meaning.actions(n)), n, Model.join(m, Model.join(T.Known{[T.CdFailed{ps}]}, n)))

def is_pwsh(c: T.Call) -> Bool:
  match c:
    case T.Call{name, args, cwds, root, home, state, rules}:
      String.eq(name, "PowerShell")

# n: all that the call can do. What it does only if a cd fails is told apart when n is not
# allowed: most calls are, and this reads the call again.
def finer(allowed: Bool, +c: T.Call, n: T.Meaning) -> T.Meaning:
  match allowed:
    case True{}:
      n
    case False{}:
      apart(is_pwsh(c), ModelTools.tool(True{}, c), n)

def judge(+c: T.Call, m: T.Meaning) -> T.Verdict:
  Guard.run_m(Call.table(c), Call.ctx(c), m)

def meaning(+c: T.Call) -> T.Meaning:
  +n = ModelTools.tool(False{}, c)
  finer(Verdict.is_allow(judge(c, n)), c, n)

# v: the verdict on n
def decide.k(v: T.Verdict, +c: T.Call, n: T.Meaning) -> T.Verdict:
  match v:
    case T.Allow{}:
      T.Allow{}
    case T.Deny{r}:
      judge(c, finer(False{}, c, n))

# the same as judge(c, meaning(c)), but the verdict on n is made only once (laws/policy)
def decide(+c: T.Call) -> T.Verdict:
  +n = ModelTools.tool(False{}, c)
  decide.k(judge(c, n), c, n)
