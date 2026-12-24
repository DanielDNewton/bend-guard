# bend-guard: proof of LAWS.bend beside this file. Policy.decide takes the verdict v on all that
# the call can do. When that is Allow, all of it is the meaning, so it is the answer too.

import Base
import ../../core/Types.bend as T
import ../../core/Verdict.bend as Verdict
import ../../core/Answer.bend as Answer
import ../../core/ModelTools.bend as ModelTools
import ../../base/Policy.bend as Policy
import ./LAWS.bend as Laws

def settled(v: T.Verdict, +c: T.Call, +n: T.Meaning) -> {Answer.judge(c, n) == v : T.Verdict} -> {Answer.decide.k(v, c, n) == Answer.judge(c, Answer.finer(Verdict.is_allow(v), c, n)) : T.Verdict}:
  match v:
    case T.Allow{}:
      e => Equal.sym(T.Verdict, Answer.judge(c, n), T.Allow{}, e)
    case T.Deny{r}:
      e => {==}

def Laws.run_is_translator_then_policy(c):
  settled(Answer.judge(c, ModelTools.tool(False{}, c)), c, ModelTools.tool(False{}, c))({==})
