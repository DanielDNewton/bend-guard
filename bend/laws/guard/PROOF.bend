# bend-guard: proofs of LAWS.bend beside this file. own_files uses the same steps as the
# rules (laws/rules). quiet goes the other way: each check of the policy goes through the
# actions, and an action that has nothing to do with a place gives False in it.

import Base
import ../../core/Types.bend as T
import ../../core/Verdict.bend as Verdict
import ../../core/Path.bend as Path
import ../../core/Meaning.bend as Meaning
import ../../core/Protect.bend as Protect
import ../../core/Guard.bend as Guard
import ../path/PROOF.bend as PathProof
import ../rules/PROOF.bend as RulesProof
import ./LAWS.bend as Laws

# ---------------------------------------------------------------------------
# Bool and verdicts

def or_false(a: Bool, -b: Bool) -> {a == False{} : Bool} -> {b == False{} : Bool} -> {Bool.or(a, b) == False{} : Bool}:
  match a:
    case True{}:
      ha => hb => Empty.absurd({True{} == False{} : Bool}, RulesProof.true_ne_false(ha))
    case False{}:
      ha => hb => hb

def not_true(b: Bool) -> {Bool.not(b) == True{} : Bool} -> {b == False{} : Bool}:
  match b:
    case True{}:
      h => Empty.absurd({True{} == False{} : Bool}, PathProof.false_ne_true(h))
    case False{}:
      h => {==}

# p and z do not overlap, so p is not in z
def not_in(a: Bool, -b: Bool) -> {Bool.not(Bool.or(a, b)) == True{} : Bool} -> {a == False{} : Bool}:
  match a:
    case True{}:
      h => Empty.absurd({True{} == False{} : Bool}, PathProof.false_ne_true(h))
    case False{}:
      h => {==}

def allow_unless(b: Bool, -r: String) -> {b == False{} : Bool} -> {Verdict.is_allow(Guard.deny_if(b, r)) == True{} : Bool}:
  match b:
    case True{}:
      h => Empty.absurd({False{} == True{} : Bool}, RulesProof.true_ne_false(h))
    case False{}:
      h => {==}

def judged_no(b: Bool, -r: T.Rule, -root: T.Path, -x: T.Ctx, -xs: List<&2, T.Action>) -> {b == False{} : Bool} -> {Verdict.is_allow(Guard.judged(b, r, root, x, xs)) == True{} : Bool}:
  match b:
    case True{}:
      h => Empty.absurd({False{} == True{} : Bool}, RulesProof.true_ne_false(h))
    case False{}:
      h => {==}

def both_allow(v: T.Verdict, -w: T.Verdict) -> {Verdict.is_allow(v) == True{} : Bool} -> {Verdict.is_allow(w) == True{} : Bool} -> {Verdict.is_allow(Verdict.both(v, w)) == True{} : Bool}:
  match v:
    case T.Allow{}:
      hv => hw => hw
    case T.Deny{r}:
      hv => hw => hv

# ---------------------------------------------------------------------------
# Actions that are apart from z neither change nor read anything in it

def hit_no(a: T.Action, +z: T.Path) -> {Laws.apart.one(a, z) == True{} : Bool} -> {Guard.hit.one(a, z) == False{} : Bool}:
  match a:
    case T.Write{+q}:
      not_in(Path.under(q, z), Path.under(z, q))
    case T.Print{+q}:
      not_in(Path.under(q, z), Path.under(z, q))
    case T.Delete{+q}:
      not_in(Path.under(q, z), Path.under(z, q))
    case T.MakeDir{+q}:
      not_in(Path.under(q, z), Path.under(z, q))
    case T.WriteTree{+q}:
      not_true(Path.overlaps(q, z))
    case T.DeleteTree{+q}:
      not_true(Path.overlaps(q, z))
    case T.MoveFrom{+q}:
      not_true(Path.overlaps(q, z))
    case T.Read{q}:
      h => {==}
    case T.ReadTree{q}:
      h => {==}
    case T.ListDir{q}:
      h => {==}
    case T.HiddenDelete{}:
      h => {==}
    case T.ChangeDir{q}:
      h => {==}
    case T.GitRead{}:
      h => {==}
    case T.GitRef{}:
      h => {==}
    case T.GitPush{d, f, rf, bl}:
      h => {==}
    case T.NpmInstall{ps}:
      h => {==}
    case T.RunScript{n}:
      h => {==}
    case T.Inert{}:
      h => {==}
    case T.CdFailed{ps}:
      h => {==}

def edit_no(a: T.Action, +z: T.Path) -> {Laws.apart.one(a, z) == True{} : Bool} -> {Guard.edit.one(a, z) == False{} : Bool}:
  match a:
    case T.Write{+q}:
      not_in(Path.under(q, z), Path.under(z, q))
    case T.WriteTree{+q}:
      not_in(Path.under(q, z), Path.under(z, q))
    case T.MakeDir{q}:
      h => {==}
    case T.Read{q}:
      h => {==}
    case T.ReadTree{q}:
      h => {==}
    case T.ListDir{q}:
      h => {==}
    case T.Delete{q}:
      h => {==}
    case T.DeleteTree{q}:
      h => {==}
    case T.HiddenDelete{}:
      h => {==}
    case T.MoveFrom{q}:
      h => {==}
    case T.ChangeDir{q}:
      h => {==}
    case T.GitRead{}:
      h => {==}
    case T.GitRef{}:
      h => {==}
    case T.GitPush{d, f, rf, bl}:
      h => {==}
    case T.NpmInstall{ps}:
      h => {==}
    case T.RunScript{n}:
      h => {==}
    case T.Print{q}:
      h => {==}
    case T.Inert{}:
      h => {==}
    case T.CdFailed{ps}:
      h => {==}

def read_no(a: T.Action, +z: T.Path) -> {Laws.apart.one(a, z) == True{} : Bool} -> {Guard.read.one(a, z) == False{} : Bool}:
  match a:
    case T.Read{+q}:
      not_in(Path.under(q, z), Path.under(z, q))
    case T.ReadTree{+q}:
      not_in(Path.under(q, z), Path.under(z, q))
    case T.Write{q}:
      h => {==}
    case T.Delete{q}:
      h => {==}
    case T.MakeDir{q}:
      h => {==}
    case T.WriteTree{q}:
      h => {==}
    case T.DeleteTree{q}:
      h => {==}
    case T.MoveFrom{q}:
      h => {==}
    case T.ListDir{q}:
      h => {==}
    case T.HiddenDelete{}:
      h => {==}
    case T.ChangeDir{q}:
      h => {==}
    case T.GitRead{}:
      h => {==}
    case T.GitRef{}:
      h => {==}
    case T.GitPush{d, f, rf, bl}:
      h => {==}
    case T.NpmInstall{ps}:
      h => {==}
    case T.RunScript{n}:
      h => {==}
    case T.Print{q}:
      h => {==}
    case T.Inert{}:
      h => {==}
    case T.CdFailed{ps}:
      h => {==}

def hits_no(xs: List<&2, T.Action>, +z: T.Path, met: Bool) -> {met == False{} : Bool} -> {Laws.apart(xs, z) == True{} : Bool} -> {Guard.hit(xs, z, met) == False{} : Bool}:
  match xs met:
    case _ True{}:
      e => h => e
    case Nil{} False{}:
      e => h => {==}
    case +a <> +t False{}:
      e => +h => hits_no(t, z, Guard.hit.one(a, z), hit_no(a, z, PathProof.and_l(Laws.apart.one(a, z), Laws.apart(t, z), h)), PathProof.and_r(Laws.apart.one(a, z), Laws.apart(t, z), h))

def edits_no(xs: List<&2, T.Action>, +z: T.Path, met: Bool) -> {met == False{} : Bool} -> {Laws.apart(xs, z) == True{} : Bool} -> {Guard.edit(xs, z, met) == False{} : Bool}:
  match xs met:
    case _ True{}:
      e => h => e
    case Nil{} False{}:
      e => h => {==}
    case +a <> +t False{}:
      e => +h => edits_no(t, z, Guard.edit.one(a, z), edit_no(a, z, PathProof.and_l(Laws.apart.one(a, z), Laws.apart(t, z), h)), PathProof.and_r(Laws.apart.one(a, z), Laws.apart(t, z), h))

def reads_no(xs: List<&2, T.Action>, +z: T.Path, met: Bool) -> {met == False{} : Bool} -> {Laws.apart(xs, z) == True{} : Bool} -> {Guard.read(xs, z, met) == False{} : Bool}:
  match xs met:
    case _ True{}:
      e => h => e
    case Nil{} False{}:
      e => h => {==}
    case +a <> +t False{}:
      e => +h => reads_no(t, z, Guard.read.one(a, z), read_no(a, z, PathProof.and_l(Laws.apart.one(a, z), Laws.apart(t, z), h)), PathProof.and_r(Laws.apart.one(a, z), Laws.apart(t, z), h))

# ---------------------------------------------------------------------------
# Actions without a push and a recursive delete

def tree_no(a: T.Action, +root: T.Path, +z: T.Path, +x: T.Ctx) -> {Laws.plain.one(a) == True{} : Bool} -> {Guard.tree.one(a, root, z, x) == False{} : Bool}:
  match a:
    case T.DeleteTree{+q}:
      h => Empty.absurd({Guard.tree.one(T.DeleteTree{q}, root, z, x) == False{} : Bool}, PathProof.false_ne_true(h))
    case T.HiddenDelete{}:
      h => Empty.absurd({True{} == False{} : Bool}, PathProof.false_ne_true(h))
    case T.Read{q}:
      h => {==}
    case T.ReadTree{q}:
      h => {==}
    case T.ListDir{q}:
      h => {==}
    case T.Write{q}:
      h => {==}
    case T.WriteTree{q}:
      h => {==}
    case T.Delete{q}:
      h => {==}
    case T.MoveFrom{q}:
      h => {==}
    case T.MakeDir{q}:
      h => {==}
    case T.ChangeDir{q}:
      h => {==}
    case T.GitRead{}:
      h => {==}
    case T.GitRef{}:
      h => {==}
    case T.GitPush{d, f, rf, bl}:
      h => {==}
    case T.NpmInstall{ps}:
      h => {==}
    case T.RunScript{n}:
      h => {==}
    case T.Print{q}:
      h => {==}
    case T.Inert{}:
      h => {==}
    case T.CdFailed{ps}:
      h => {==}

def force_no(a: T.Action, +root: T.Path) -> {Laws.plain.one(a) == True{} : Bool} -> {Guard.force.one(a, root) == False{} : Bool}:
  match a:
    case T.GitPush{+d, +f, +rf, +bl}:
      h => Empty.absurd({Guard.force.one(T.GitPush{d, f, rf, bl}, root) == False{} : Bool}, PathProof.false_ne_true(h))
    case T.Read{q}:
      h => {==}
    case T.ReadTree{q}:
      h => {==}
    case T.ListDir{q}:
      h => {==}
    case T.Write{q}:
      h => {==}
    case T.WriteTree{q}:
      h => {==}
    case T.Delete{q}:
      h => {==}
    case T.DeleteTree{q}:
      h => {==}
    case T.HiddenDelete{}:
      h => {==}
    case T.MoveFrom{q}:
      h => {==}
    case T.MakeDir{q}:
      h => {==}
    case T.ChangeDir{q}:
      h => {==}
    case T.GitRead{}:
      h => {==}
    case T.GitRef{}:
      h => {==}
    case T.NpmInstall{ps}:
      h => {==}
    case T.RunScript{n}:
      h => {==}
    case T.Print{q}:
      h => {==}
    case T.Inert{}:
      h => {==}
    case T.CdFailed{ps}:
      h => {==}

def push_no(a: T.Action, +root: T.Path, +b: String) -> {Laws.plain.one(a) == True{} : Bool} -> {Guard.push_to.one(a, root, b) == False{} : Bool}:
  match a:
    case T.GitPush{+d, +f, +rf, +bl}:
      h => Empty.absurd({Guard.push_to.one(T.GitPush{d, f, rf, bl}, root, b) == False{} : Bool}, PathProof.false_ne_true(h))
    case T.Read{q}:
      h => {==}
    case T.ReadTree{q}:
      h => {==}
    case T.ListDir{q}:
      h => {==}
    case T.Write{q}:
      h => {==}
    case T.WriteTree{q}:
      h => {==}
    case T.Delete{q}:
      h => {==}
    case T.DeleteTree{q}:
      h => {==}
    case T.HiddenDelete{}:
      h => {==}
    case T.MoveFrom{q}:
      h => {==}
    case T.MakeDir{q}:
      h => {==}
    case T.ChangeDir{q}:
      h => {==}
    case T.GitRead{}:
      h => {==}
    case T.GitRef{}:
      h => {==}
    case T.NpmInstall{ps}:
      h => {==}
    case T.RunScript{n}:
      h => {==}
    case T.Print{q}:
      h => {==}
    case T.Inert{}:
      h => {==}
    case T.CdFailed{ps}:
      h => {==}

def trees_no(xs: List<&2, T.Action>, +root: T.Path, +z: T.Path, +x: T.Ctx, met: Bool) -> {met == False{} : Bool} -> {Laws.plain(xs) == True{} : Bool} -> {Guard.tree(xs, root, z, x, met) == False{} : Bool}:
  match xs met:
    case _ True{}:
      e => h => e
    case Nil{} False{}:
      e => h => {==}
    case +a <> +t False{}:
      e => +h => trees_no(t, root, z, x, Guard.tree.one(a, root, z, x), tree_no(a, root, z, x, PathProof.and_l(Laws.plain.one(a), Laws.plain(t), h)), PathProof.and_r(Laws.plain.one(a), Laws.plain(t), h))

def forces_no(xs: List<&2, T.Action>, +root: T.Path, met: Bool) -> {met == False{} : Bool} -> {Laws.plain(xs) == True{} : Bool} -> {Guard.force(xs, root, met) == False{} : Bool}:
  match xs met:
    case _ True{}:
      e => h => e
    case Nil{} False{}:
      e => h => {==}
    case +a <> +t False{}:
      e => +h => forces_no(t, root, Guard.force.one(a, root), force_no(a, root, PathProof.and_l(Laws.plain.one(a), Laws.plain(t), h)), PathProof.and_r(Laws.plain.one(a), Laws.plain(t), h))

def pushes_no(xs: List<&2, T.Action>, +root: T.Path, +b: String, met: Bool) -> {met == False{} : Bool} -> {Laws.plain(xs) == True{} : Bool} -> {Guard.push_to(xs, root, b, met) == False{} : Bool}:
  match xs met:
    case _ True{}:
      e => h => e
    case Nil{} False{}:
      e => h => {==}
    case +a <> +t False{}:
      e => +h => pushes_no(t, root, b, Guard.push_to.one(a, root, b), push_no(a, root, b, PathProof.and_l(Laws.plain.one(a), Laws.plain(t), h)), PathProof.and_r(Laws.plain.one(a), Laws.plain(t), h))

# ---------------------------------------------------------------------------
# So no rule is broken, and every verdict on the way is an Allow

def rule_no(r: T.Rule, +root: T.Path, +x: T.Ctx, +xs: List<&2, T.Action>) -> {Laws.plain(xs) == True{} : Bool} -> {Laws.apart.rule(r, root, xs) == True{} : Bool} -> {Guard.broken(r, root, x, xs) == False{} : Bool}:
  match r:
    case T.NoChange{+rel}:
      hp => h => hits_no(xs, Path.child(root, rel), False{}, {==}, h)
    case T.NoEdit{+rel}:
      hp => h => edits_no(xs, Path.child(root, rel), False{}, {==}, h)
    case T.NoReadOrChange{+rel}:
      hp => +h => or_false(Guard.hit(xs, Path.child(root, rel), False{}), Guard.read(xs, Path.child(root, rel), False{}), hits_no(xs, Path.child(root, rel), False{}, {==}, h), reads_no(xs, Path.child(root, rel), False{}, {==}, h))
    case T.TreeDeleteOnlyUnder{+rel}:
      hp => h => trees_no(xs, root, Path.child(root, rel), x, False{}, {==}, hp)
    case T.NoForcePush{}:
      hp => h => forces_no(xs, root, False{}, {==}, hp)
    case T.NoPushTo{+b}:
      hp => h => pushes_no(xs, root, b, False{}, {==}, hp)

def rules_allow(rs: List<&2, T.Rule>, +root: T.Path, +x: T.Ctx, +xs: List<&2, T.Action>) -> {Laws.plain(xs) == True{} : Bool} -> {Laws.apart.rules(rs, root, xs) == True{} : Bool} -> {Verdict.is_allow(Guard.rules.v(rs, root, x, xs)) == True{} : Bool}:
  match rs:
    case Nil{}:
      hp => h => {==}
    case +r <> +t:
      +hp => +h => both_allow(Guard.judged(Guard.broken(r, root, x, xs), r, root, x, xs), Guard.rules.v(t, root, x, xs),
        judged_no(Guard.broken(r, root, x, xs), r, root, x, xs)(rule_no(r, root, x, xs, hp, PathProof.and_l(Laws.apart.rule(r, root, xs), Laws.apart.rules(t, root, xs), h))),
        rules_allow(t, root, x, xs, hp, PathProof.and_r(Laws.apart.rule(r, root, xs), Laws.apart.rules(t, root, xs), h)))

def table_allow(table: List<&2, T.Project>, +x: T.Ctx, +xs: List<&2, T.Action>) -> {Laws.plain(xs) == True{} : Bool} -> {Laws.apart.table(table, xs) == True{} : Bool} -> {Verdict.is_allow(Guard.table.v(table, x, xs)) == True{} : Bool}:
  match table:
    case Nil{}:
      hp => h => {==}
    case T.Project{+root, +rs} <> +t:
      +hp => +h => both_allow(Guard.rules.v(rs, root, x, xs), Guard.table.v(t, x, xs),
        rules_allow(rs, root, x, xs, hp, PathProof.and_l(Laws.apart.rules(rs, root, xs), Laws.apart.table(t, xs), h)),
        table_allow(t, x, xs, hp, PathProof.and_r(Laws.apart.rules(rs, root, xs), Laws.apart.table(t, xs), h)))

def own_allow(+x: T.Ctx, +xs: List<&2, T.Action>) -> {Laws.apart(xs, Protect.rules_file(x)) == True{} : Bool} -> {Laws.apart(xs, Protect.folder(x)) == True{} : Bool} -> {Verdict.is_allow(Guard.own.v(x, xs)) == True{} : Bool}:
  h1 => h2 => both_allow(Guard.deny_if(Guard.hit(xs, Protect.rules_file(x), False{}), Guard.why.rules_file()), Guard.deny_if(Guard.hit(xs, Protect.folder(x), False{}), Guard.why.state()),
    allow_unless(Guard.hit(xs, Protect.rules_file(x), False{}), Guard.why.rules_file(), hits_no(xs, Protect.rules_file(x), False{}, {==}, h1)),
    allow_unless(Guard.hit(xs, Protect.folder(x), False{}), Guard.why.state(), hits_no(xs, Protect.folder(x), False{}, {==}, h2)))

# ---------------------------------------------------------------------------
# The laws

def own_deny(+x: T.Ctx, +xs: List<&2, T.Action>, +p: T.Path) -> {Meaning.changes.list(xs, p) == True{} : Bool} -> {Protect.own(x, p) == True{} : Bool} -> {Verdict.is_deny(Guard.own.v(x, xs)) == True{} : Bool}:
  +h1 => RulesProof.or_case(Path.under(p, Protect.rules_file(x)), Path.under(p, Protect.folder(x)), Verdict.is_deny(Guard.own.v(x, xs)),
    h => RulesProof.both_deny_l(Guard.deny_if(Guard.hit(xs, Protect.rules_file(x), False{}), Guard.why.rules_file()), Guard.deny_if(Guard.hit(xs, Protect.folder(x), False{}), Guard.why.state()),
      RulesProof.deny_if_true(Guard.hit(xs, Protect.rules_file(x), False{}), Guard.why.rules_file(), RulesProof.changes_hit(xs, p, Protect.rules_file(x), False{}, h, h1))),
    h => RulesProof.both_deny_r(Guard.deny_if(Guard.hit(xs, Protect.rules_file(x), False{}), Guard.why.rules_file()), Guard.deny_if(Guard.hit(xs, Protect.folder(x), False{}), Guard.why.state()),
      RulesProof.deny_if_true(Guard.hit(xs, Protect.folder(x), False{}), Guard.why.state(), RulesProof.changes_hit(xs, p, Protect.folder(x), False{}, h, h1))))

def Laws.own_files(table, x, m, p, h1, h2):
  RulesProof.both_deny_l(Guard.own.v(x, Guard.sure(Meaning.actions(m))), Guard.table.v(table, x, Meaning.actions(m)), own_deny(x, Guard.sure(Meaning.actions(m)), p, h1, h2))

def Laws.noedit_lets_delete(rel, root, x, p, q):
  {==}

def Laws.quiet(table, x, m, h1, h2, h3, h4):
  both_allow(Guard.own.v(x, Guard.sure(Meaning.actions(m))), Guard.table.v(table, x, Meaning.actions(m)), own_allow(x, Guard.sure(Meaning.actions(m)), h2, h3), table_allow(table, x, Meaning.actions(m), h1, h4))

def read_last(+z: T.Path, met: Bool) -> {met == False{} : Bool} -> {Guard.read([T.ListDir{z}], z, met) == False{} : Bool}:
  match met:
    case True{}:
      h => h
    case False{}:
      h => {==}

def Laws.read_above_allowed(rel, root, x, q, h):
  read_last(Path.child(root, rel), Path.under(q, Path.child(root, rel)), h)
