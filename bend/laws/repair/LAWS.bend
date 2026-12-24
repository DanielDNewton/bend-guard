# bend-guard: laws of the repair of a protected path. Proven in PROOF.bend.
# t: the approved version, b: the one before the call, n: the one after it.
# {x == y} is equality of the versions themselves, not an answer of Repair.same.

import Base
import ../../core/Repair.bend as Repair

# If the call changed the path, the approved version stands there after the repair.
law repair_restores:
  for +t: Maybe<&2, String>
  for +b: Maybe<&2, String>
  for +n: Maybe<&2, String>
  for changed: {n == b : Maybe<&2, String>} -> Empty
  {Repair.apply(Repair.steps(t, b, n), n) == t : Maybe<&2, String>}

# After the repair the path holds the approved version or what the call left there, never a third one.
law repair_never_worse:
  for +t: Maybe<&2, String>
  for +b: Maybe<&2, String>
  for +n: Maybe<&2, String>
  Either<{Repair.apply(Repair.steps(t, b, n), n) == t : Maybe<&2, String>}, {Repair.apply(Repair.steps(t, b, n), n) == n : Maybe<&2, String>}>

# A path that the call did not change is not touched.
law repair_leaves_others:
  for +t: Maybe<&2, String>
  for +b: Maybe<&2, String>
  for +n: Maybe<&2, String>
  for unchanged: {n == b : Maybe<&2, String>}
  {Repair.steps(t, b, n) == [] : List<&2, Repair.Step>}

# A path that holds the approved version is not touched.
law repair_leaves_approved:
  for +t: Maybe<&2, String>
  for +b: Maybe<&2, String>
  for +n: Maybe<&2, String>
  for approved: {n == t : Maybe<&2, String>}
  {Repair.steps(t, b, n) == [] : List<&2, Repair.Step>}

# If a file stands at the path, it is kept before it is overwritten or removed.
law repair_loses_nothing:
  for +t: Maybe<&2, String>
  for +b: Maybe<&2, String>
  for +v: String
  {Repair.kept(Repair.steps(t, b, Some{v})) == True{} : Bool}

# A second repair right after the first one does nothing.
law repair_settles:
  for +t: Maybe<&2, String>
  for +b: Maybe<&2, String>
  for +n: Maybe<&2, String>
  {Repair.steps(t, b, Repair.apply(Repair.steps(t, b, n), n)) == [] : List<&2, Repair.Step>}

# One path of a project with its three versions.
type Place is Data:
  Place{t: Maybe<&2, String>, b: Maybe<&2, String>, n: Maybe<&2, String>}

def repaired(p: Place) -> Place:
  match p:
    case Place{+t, +b, +n}:
      Place{t, b, Repair.apply(Repair.steps(t, b, n), n)}

def repair_all(ps: List<&2, Place>) -> List<&2, Place>:
  match ps:
    case Nil{}:
      []
    case p <> r:
      repaired(p) <> repair_all(r)

# The path holds the approved version, or the one from before the call.
def Right(p: Place) -> Type:
  match p:
    case Place{t, b, n}:
      Either<{n == t : Maybe<&2, String>}, {n == b : Maybe<&2, String>}>

def AllRight(ps: List<&2, Place>) -> Type:
  match ps:
    case Nil{}:
      Unit
    case p <> r:
      Right(p) & AllRight(r)

# After every path of a project is repaired, each holds the approved version or was not changed by the call.
law repair_project:
  for ps: List<&2, Place>
  AllRight(repair_all(ps))
