# bend-guard: the policy. Guard.run_m gives the verdict on what a call does (its
# meaning m) under a table of rules. It does not know how the meaning was read, so
# each law in laws/ holds for every table and every meaning.

import Base
import ./Types.bend as T
import ./Verdict.bend as Verdict
import ./Path.bend as Path
import ./Meaning.bend as Meaning
import ./Call.bend as Call
import ./Protect.bend as Protect

def deny_if(b: Bool, why: String) -> T.Verdict:
  match b:
    case True{}:
      T.Deny{why}
    case False{}:
      T.Allow{}

# ---------------------------------------------------------------------------
# What the actions do to a place z: a file, or a folder with everything in it. Each question
# goes through the actions until one is met.

# a changes something in z: a path in z, or a folder that z is in or that is in z
def hit.one(a: T.Action, +z: T.Path) -> Bool:
  match a:
    case T.Write{q}:
      Path.under(q, z)
    case T.Print{q}:
      Path.under(q, z)
    case T.Delete{q}:
      Path.under(q, z)
    case T.MakeDir{q}:
      Path.under(q, z)
    case T.WriteTree{q}:
      Path.overlaps(q, z)
    case T.DeleteTree{q}:
      Path.overlaps(q, z)
    case T.MoveFrom{q}:
      Path.overlaps(q, z)
    case _:
      False{}

def hit(xs: List<&2, T.Action>, +z: T.Path, met: Bool) -> Bool:
  match xs met:
    case _ True{}:
      True{}
    case Nil{} False{}:
      False{}
    case a <> t False{}:
      hit(t, z, hit.one(a, z))

# a writes something at a path in z. A delete does not count, because the program that
# makes z can make it again, nor does a new folder, nor what a program prints.
def edit.one(a: T.Action, +z: T.Path) -> Bool:
  match a:
    case T.Write{q}:
      Path.under(q, z)
    case T.WriteTree{q}:
      Path.under(q, z)
    case _:
      False{}

def edit(xs: List<&2, T.Action>, +z: T.Path, met: Bool) -> Bool:
  match xs met:
    case _ True{}:
      True{}
    case Nil{} False{}:
      False{}
    case a <> t False{}:
      edit(t, z, edit.one(a, z))

# a reads something in z. A folder that z is in may be read (grep -r x .).
def read.one(a: T.Action, +z: T.Path) -> Bool:
  match a:
    case T.Read{q}:
      Path.under(q, z)
    case T.ReadTree{q}:
      Path.under(q, z)
    case _:
      False{}

def read(xs: List<&2, T.Action>, +z: T.Path, met: Bool) -> Bool:
  match xs met:
    case _ True{}:
      True{}
    case Nil{} False{}:
      False{}
    case a <> t False{}:
      read(t, z, read.one(a, z))

# ---------------------------------------------------------------------------
# Recursive deletes outside of z

# The delete is a matter of the project: it reaches into the project, or the
# shell stands there, or it is not known where the shell stands.
def tree.scope(+q: T.Path, +root: T.Path, +x: T.Ctx) -> Bool:
  Bool.or(Path.overlaps(q, root), Bool.or(Path.under(Call.Ctx.cwd(x), root), Path.is_nowhere(Call.Ctx.cwd(x))))

def tree.one(a: T.Action, +root: T.Path, +z: T.Path, +x: T.Ctx) -> Bool:
  match a:
    case T.DeleteTree{+q}:
      Bool.and(tree.scope(q, root, x), Bool.not(Path.under(q, z)))
    case T.HiddenDelete{}:
      True{}
    case _:
      False{}

def tree(xs: List<&2, T.Action>, +root: T.Path, +z: T.Path, +x: T.Ctx, met: Bool) -> Bool:
  match xs met:
    case _ True{}:
      True{}
    case Nil{} False{}:
      False{}
    case a <> t False{}:
      tree(t, root, z, x, tree.one(a, root, z, x))

def hidden.one(a: T.Action) -> Bool:
  match a:
    case T.HiddenDelete{}:
      True{}
    case _:
      False{}

def hidden(xs: List<&2, T.Action>, met: Bool) -> Bool:
  match xs met:
    case _ True{}:
      True{}
    case Nil{} False{}:
      False{}
    case a <> t False{}:
      hidden(t, hidden.one(a))

# ---------------------------------------------------------------------------
# Pushes from a folder of the project. blind: it does not show its branch, and git's hook
# does not see it either; then a folder that is not known counts too.

def near(+dir: T.Path, +root: T.Path, blind: Bool) -> Bool:
  Bool.or(Path.under(dir, root), Bool.and(blind, Path.is_nowhere(dir)))

def force.one(a: T.Action, +root: T.Path) -> Bool:
  match a:
    case T.GitPush{dir, force, refs, blind}:
      Bool.and(near(dir, root, blind), force)
    case _:
      False{}

def force(xs: List<&2, T.Action>, +root: T.Path, met: Bool) -> Bool:
  match xs met:
    case _ True{}:
      True{}
    case Nil{} False{}:
      False{}
    case a <> t False{}:
      force(t, root, force.one(a, root))

def elem(+s: String, xs: List<&2, String>) -> Bool:
  match xs:
    case Nil{}:
      False{}
    case h <> t:
      Bool.or(Path.Seg.eq(h, s), elem(s, t))

def push_to.one(a: T.Action, +root: T.Path, +b: String) -> Bool:
  match a:
    case T.GitPush{dir, force, refs, +blind}:
      Bool.and(near(dir, root, blind), Bool.or(blind, elem(b, refs)))
    case _:
      False{}

def push_to(xs: List<&2, T.Action>, +root: T.Path, +b: String, met: Bool) -> Bool:
  match xs met:
    case _ True{}:
      True{}
    case Nil{} False{}:
      False{}
    case a <> t False{}:
      push_to(t, root, b, push_to.one(a, root, b))

# ---------------------------------------------------------------------------
# The rules

# the actions xs break the rule r of the project at root
def broken(r: T.Rule, +root: T.Path, +x: T.Ctx, +xs: List<&2, T.Action>) -> Bool:
  match r:
    case T.NoChange{rel}:
      hit(xs, Path.child(root, rel), False{})
    case T.NoEdit{rel}:
      edit(xs, Path.child(root, rel), False{})
    case T.NoReadOrChange{+rel}:
      Bool.or(hit(xs, Path.child(root, rel), False{}), read(xs, Path.child(root, rel), False{}))
    case T.TreeDeleteOnlyUnder{rel}:
      tree(xs, root, Path.child(root, rel), x, False{})
    case T.NoForcePush{}:
      force(xs, root, False{})
    case T.NoPushTo{b}:
      push_to(xs, root, b, False{})

def why.tree(hid: Bool, rel: String) -> String:
  match hid:
    case True{}:
      "bend-guard: folders may be deleted with everything in them only under " ++ rel ++ ", and this command holds such a delete that cannot be checked. Run the delete as a command of its own, with the path written out."
    case False{}:
      "bend-guard: folders may be deleted with everything in them only under " ++ rel ++ ". Delete single files, or ask the user to delete the folder."

# what Claude is told: the rule, and what to do instead
def why.rule(r: T.Rule, xs: List<&2, T.Action>) -> String:
  match r:
    case T.NoChange{rel}:
      "bend-guard: " ++ rel ++ " may not be changed. Leave it as it is, and tell the user what you would change."
    case T.NoEdit{rel}:
      "bend-guard: " ++ rel ++ " may not be edited by hand. Change what it is made from, and run the program that writes it."
    case T.NoReadOrChange{rel}:
      "bend-guard: " ++ rel ++ " may not be read or changed. Go on without it, or ask the user for what you need from it."
    case T.TreeDeleteOnlyUnder{rel}:
      why.tree(hidden(xs, False{}), rel)
    case T.NoForcePush{}:
      "bend-guard: a forced push is not allowed. Push without --force and --mirror, and without + before the branch."
    case T.NoPushTo{b}:
      "bend-guard: a push to " ++ b ++ " is not allowed. Name another branch in the command, as in git push origin <branch>, and leave out --no-verify."

# what the call does when no cd fails: the actions before CdFailed
def sure.go(xs: List<&2, T.Action>, acc: List<&2, T.Action>) -> List<&2, T.Action>:
  match xs:
    case Nil{}:
      List.reverse(&2, T.Action, acc)
    case T.CdFailed{ps} <> t:
      List.reverse(&2, T.Action, acc)
    case a <> t:
      sure.go(t, a <> acc)

def sure(xs: List<&2, T.Action>) -> List<&2, T.Action>:
  sure.go(xs, [])

# lost: the rule is broken only if a cd fails. PowerShell 5.1 has no &&.
def why.lost(xs: List<&2, T.Action>, lost: Bool) -> String:
  match xs lost:
    case T.CdFailed{True{}} <> t True{}:
      " This happens only if the cd before it fails: write the path from the project."
    case T.CdFailed{False{}} <> t True{}:
      " This happens only if the cd before it fails: write cd <folder> && <command>, or the path from the project."
    case a <> t True{}:
      why.lost(t, True{})
    case _ _:
      ""

def judged(b: Bool, +r: T.Rule, root: T.Path, x: T.Ctx, +xs: List<&2, T.Action>) -> T.Verdict:
  match b:
    case True{}:
      T.Deny{why.rule(r, xs) ++ why.lost(xs, Bool.not(broken(r, root, x, sure(xs))))}
    case False{}:
      T.Allow{}

def rules.v(rs: List<&2, T.Rule>, +root: T.Path, +x: T.Ctx, +xs: List<&2, T.Action>) -> T.Verdict:
  match rs:
    case Nil{}:
      T.Allow{}
    case +r <> t:
      Verdict.both(judged(broken(r, root, x, xs), r, root, x, xs), rules.v(t, root, x, xs))

def table.v(table: List<&2, T.Project>, +x: T.Ctx, +xs: List<&2, T.Action>) -> T.Verdict:
  match table:
    case Nil{}:
      T.Allow{}
    case T.Project{root, rules} <> t:
      Verdict.both(rules.v(rules, root, x, xs), table.v(t, x, xs))

# ---------------------------------------------------------------------------
# bend-guard's own files. The plugin puts them back after every call, so what a call does to
# them only if a cd fails does not count.

def why.rules_file() -> String:
  "bend-guard: this changes BEND_RULES.md, which only the user edits. Leave the file out, or tell the user which line you would change, and how."

def why.state() -> String:
  "bend-guard: this changes the folder in which bend-guard keeps its rules and copies. Leave it as it is."

def own.v(+x: T.Ctx, +xs: List<&2, T.Action>) -> T.Verdict:
  Verdict.both(deny_if(hit(xs, Protect.rules_file(x), False{}), why.rules_file()), deny_if(hit(xs, Protect.folder(x), False{}), why.state()))

# ---------------------------------------------------------------------------

def run.xs(+table: List<&2, T.Project>, +x: T.Ctx, +xs: List<&2, T.Action>) -> T.Verdict:
  Verdict.both(own.v(x, sure(xs)), table.v(table, x, xs))

def run_m(+table: List<&2, T.Project>, +x: T.Ctx, m: T.Meaning) -> T.Verdict:
  run.xs(table, x, Meaning.actions(m))
