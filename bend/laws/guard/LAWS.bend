# bend-guard: laws of the policy besides those of the rules (laws/rules). They hold for
# every table of rules, for every meaning m, and wherever the shell is (x). Proven in
# PROOF.bend.

import Base
import ../../core/Types.bend as T
import ../../core/Verdict.bend as Verdict
import ../../core/Path.bend as Path
import ../../core/Meaning.bend as Meaning
import ../../core/Protect.bend as Protect
import ../../core/Guard.bend as Guard

# A call that changes BEND_RULES.md of the project, or anything in bend-guard's own
# folder, is refused, whatever the rules are. What it does only if a cd fails does not
# count here (Guard.sure).
law own_files:
  for +table: List<&2, T.Project>
  for +x: T.Ctx
  for +m: T.Meaning
  for +p: T.Path
  for h1: {Meaning.changes.list(Guard.sure(Meaning.actions(m)), p) == True{} : Bool}
  for h2: {Protect.own(x, p) == True{} : Bool}
  {Verdict.is_deny(Guard.run_m(table, x, m)) == True{} : Bool}

# NoEdit lets a call delete any path p or move it away, make any folder q, and send what a
# program prints to any path p.
law noedit_lets_delete:
  for +rel: String
  for +root: T.Path
  for +x: T.Ctx
  for +p: T.Path
  for +q: T.Path
  {Guard.broken(T.NoEdit{rel}, root, x, [T.Delete{p}, T.DeleteTree{p}, T.MoveFrom{p}, T.MakeDir{q}, T.Print{p}]) == False{} : Bool}

# the path that a reads or changes, if any, neither is z, nor is in z, nor has z in it
def apart.one(a: T.Action, +z: T.Path) -> Bool:
  match a:
    case T.Read{p}:
      Bool.not(Path.overlaps(p, z))
    case T.ReadTree{p}:
      Bool.not(Path.overlaps(p, z))
    case T.Write{p}:
      Bool.not(Path.overlaps(p, z))
    case T.Print{p}:
      Bool.not(Path.overlaps(p, z))
    case T.WriteTree{p}:
      Bool.not(Path.overlaps(p, z))
    case T.Delete{p}:
      Bool.not(Path.overlaps(p, z))
    case T.DeleteTree{p}:
      Bool.not(Path.overlaps(p, z))
    case T.MoveFrom{p}:
      Bool.not(Path.overlaps(p, z))
    case T.MakeDir{p}:
      Bool.not(Path.overlaps(p, z))
    case _:
      True{}

def apart(xs: List<&2, T.Action>, +z: T.Path) -> Bool:
  match xs:
    case Nil{}:
      True{}
    case a <> t:
      Bool.and(apart.one(a, z), apart(t, z))

# the same for the path of a rule. TreeDeleteOnlyUnder names where a delete may be, so
# its path does not count, and rules about pushes have none.
def apart.rule(r: T.Rule, +root: T.Path, +xs: List<&2, T.Action>) -> Bool:
  match r:
    case T.NoChange{rel}:
      apart(xs, Path.child(root, rel))
    case T.NoEdit{rel}:
      apart(xs, Path.child(root, rel))
    case T.NoReadOrChange{rel}:
      apart(xs, Path.child(root, rel))
    case _:
      True{}

def apart.rules(rs: List<&2, T.Rule>, +root: T.Path, +xs: List<&2, T.Action>) -> Bool:
  match rs:
    case Nil{}:
      True{}
    case r <> t:
      Bool.and(apart.rule(r, root, xs), apart.rules(t, root, xs))

def apart.table(table: List<&2, T.Project>, +xs: List<&2, T.Action>) -> Bool:
  match table:
    case Nil{}:
      True{}
    case T.Project{root, rs} <> t:
      Bool.and(apart.rules(rs, root, xs), apart.table(t, xs))

def plain.one(a: T.Action) -> Bool:
  match a:
    case T.DeleteTree{p}:
      False{}
    case T.HiddenDelete{}:
      False{}
    case T.GitPush{dir, force, refs, blind}:
      False{}
    case _:
      True{}

# no push and no recursive delete
def plain(xs: List<&2, T.Action>) -> Bool:
  match xs:
    case Nil{}:
      True{}
    case a <> t:
      Bool.and(plain.one(a), plain(t))

# A call that has nothing to do with the rules is allowed: what was understood of it is
# no push and no recursive delete, and reads and changes nothing that has to do with
# BEND_RULES.md, with bend-guard's own folder or with the path of a rule. So a command that
# could not be read is not refused for that, unless a recursive delete was seen in its text
# (HiddenDelete).
law quiet:
  for +table: List<&2, T.Project>
  for +x: T.Ctx
  for +m: T.Meaning
  for +h1: {plain(Meaning.actions(m)) == True{} : Bool}
  for h2: {apart(Guard.sure(Meaning.actions(m)), Protect.rules_file(x)) == True{} : Bool}
  for h3: {apart(Guard.sure(Meaning.actions(m)), Protect.folder(x)) == True{} : Bool}
  for h4: {apart.table(table, Meaning.actions(m)) == True{} : Bool}
  {Verdict.is_allow(Guard.run_m(table, x, m)) == True{} : Bool}

# NoReadOrChange{rel} lets a call read a folder that has rel in it, and list the names in
# rel.
law read_above_allowed:
  for +rel: String
  for +root: T.Path
  for +x: T.Ctx
  for +q: T.Path
  for h: {Path.under(q, Path.child(root, rel)) == False{} : Bool}
  {Guard.broken(T.NoReadOrChange{rel}, root, x, [T.ReadTree{q}, T.ListDir{Path.child(root, rel)}]) == False{} : Bool}
