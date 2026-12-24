# bend-guard: the functions that hooks/ calls, and no others. The compiled module
# gives them under the names that stand here.

import Base
import ../core/Types.bend as T
import ../core/Answer.bend as Answer
import ../core/Repair.bend as Mend

# what the call does, as far as it can be read
def Policy.meaning(c: T.Call) -> T.Meaning:
  Answer.meaning(c)

# the answer to the call
def Policy.decide(c: T.Call) -> T.Verdict:
  Answer.decide(c)

# what to do with one protected path after a call: t the approved version, b the
# one before the call, n the one after it
def Repair.steps(+t: Maybe<&2, String>, b: Maybe<&2, String>, +n: Maybe<&2, String>) -> List<&2, Mend.Step>:
  Mend.steps(t, b, n)
