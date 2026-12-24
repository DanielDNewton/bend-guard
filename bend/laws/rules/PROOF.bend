# bend-guard: proofs of LAWS.bend beside this file. A rule that is broken gives a Deny, and a
# Deny is kept by every rule and project around it (in_table). An action that a law is about
# breaks its rule (the rest).

import Base
import ../../core/Types.bend as T
import ../../core/Verdict.bend as Verdict
import ../../core/Path.bend as Path
import ../../core/Meaning.bend as Meaning
import ../../core/Call.bend as Call
import ../../core/Guard.bend as Guard
import ../path/LAWS.bend as PathLaws
import ../path/PROOF.bend as PathProof
import ./LAWS.bend as Laws

# ---------------------------------------------------------------------------
# Bool

def true_ne_false(e: {True{} == False{} : Bool}) -> Empty:
  PathProof.false_ne_true(Equal.sym(Bool, True{}, False{}, e))

def not_false(b: Bool) -> {b == False{} : Bool} -> {Bool.not(b) == True{} : Bool}:
  match b:
    case True{}:
      h => Empty.absurd({False{} == True{} : Bool}, true_ne_false(h))
    case False{}:
      h => {==}

# ---------------------------------------------------------------------------
# 1. A Deny is kept

def both_deny_l(v: T.Verdict, -w: T.Verdict) -> {Verdict.is_deny(v) == True{} : Bool} -> {Verdict.is_deny(Verdict.both(v, w)) == True{} : Bool}:
  match v:
    case T.Allow{}:
      h => Empty.absurd({Verdict.is_deny(w) == True{} : Bool}, PathProof.false_ne_true(h))
    case T.Deny{r}:
      h => {==}

def both_deny_r(v: T.Verdict, -w: T.Verdict) -> {Verdict.is_deny(w) == True{} : Bool} -> {Verdict.is_deny(Verdict.both(v, w)) == True{} : Bool}:
  match v:
    case T.Allow{}:
      h => h
    case T.Deny{r}:
      h => {==}

def deny_if_true(b: Bool, -r: String) -> {b == True{} : Bool} -> {Verdict.is_deny(Guard.deny_if(b, r)) == True{} : Bool}:
  match b:
    case True{}:
      h => {==}
    case False{}:
      h => Empty.absurd({False{} == True{} : Bool}, PathProof.false_ne_true(h))

def judged_true(b: Bool, -r: T.Rule, -root: T.Path, -x: T.Ctx, -xs: List<&2, T.Action>) -> {b == True{} : Bool} -> {Verdict.is_deny(Guard.judged(b, r, root, x, xs)) == True{} : Bool}:
  match b:
    case True{}:
      h => {==}
    case False{}:
      h => Empty.absurd({False{} == True{} : Bool}, PathProof.false_ne_true(h))

def rules_deny(rs1: List<&2, T.Rule>, +r: T.Rule, +rs2: List<&2, T.Rule>, +root: T.Path, +x: T.Ctx, +xs: List<&2, T.Action>) -> {Guard.broken(r, root, x, xs) == True{} : Bool} -> {Verdict.is_deny(Guard.rules.v(List.append(&2, T.Rule, rs1, r <> rs2), root, x, xs)) == True{} : Bool}:
  match rs1:
    case Nil{}:
      h => both_deny_l(Guard.judged(Guard.broken(r, root, x, xs), r, root, x, xs), Guard.rules.v(rs2, root, x, xs), judged_true(Guard.broken(r, root, x, xs), r, root, x, xs)(h))
    case +q <> +t:
      h => both_deny_r(Guard.judged(Guard.broken(q, root, x, xs), q, root, x, xs), Guard.rules.v(List.append(&2, T.Rule, t, r <> rs2), root, x, xs), rules_deny(t, r, rs2, root, x, xs, h))

def table_deny(pre: List<&2, T.Project>, +root: T.Path, +rs: List<&2, T.Rule>, +post: List<&2, T.Project>, +x: T.Ctx, +xs: List<&2, T.Action>) -> {Verdict.is_deny(Guard.rules.v(rs, root, x, xs)) == True{} : Bool} -> {Verdict.is_deny(Guard.table.v(List.append(&2, T.Project, pre, T.Project{root, rs} <> post), x, xs)) == True{} : Bool}:
  match pre:
    case Nil{}:
      h => both_deny_l(Guard.rules.v(rs, root, x, xs), Guard.table.v(post, x, xs), h)
    case T.Project{+r0, +rs0} <> +t:
      h => both_deny_r(Guard.rules.v(rs0, r0, x, xs), Guard.table.v(List.append(&2, T.Project, t, T.Project{root, rs} <> post), x, xs), table_deny(t, root, rs, post, x, xs, h))

# a rule r that the call breaks, anywhere in the table, makes run_m a Deny
def in_table(+pre: List<&2, T.Project>, +post: List<&2, T.Project>, +root: T.Path, +rs1: List<&2, T.Rule>, +r: T.Rule, +rs2: List<&2, T.Rule>, +x: T.Ctx, +m: T.Meaning) -> {Guard.broken(r, root, x, Meaning.actions(m)) == True{} : Bool} -> {Verdict.is_deny(Guard.run_m(List.append(&2, T.Project, pre, T.Project{root, List.append(&2, T.Rule, rs1, r <> rs2)} <> post), x, m)) == True{} : Bool}:
  h => both_deny_r(Guard.own.v(x, Guard.sure(Meaning.actions(m))), Guard.table.v(List.append(&2, T.Project, pre, T.Project{root, List.append(&2, T.Rule, rs1, r <> rs2)} <> post), x, Meaning.actions(m)),
    table_deny(pre, root, List.append(&2, T.Rule, rs1, r <> rs2), post, x, Meaning.actions(m),
      rules_deny(rs1, r, rs2, root, x, Meaning.actions(m), h)))

# each side of Bool.or alone gives g
def or_case(c: Bool, -r: Bool, -g: Bool) -> ({c == True{} : Bool} -> {g == True{} : Bool}) -> ({r == True{} : Bool} -> {g == True{} : Bool}) -> {Bool.or(c, r) == True{} : Bool} -> {g == True{} : Bool}:
  match c:
    case True{}:
      f1 => f2 => h => f1({==})
    case False{}:
      f1 => f2 => h => f2(h)

# ---------------------------------------------------------------------------
# 2. An action that was met counts to the end of the list

def hit_met(xs: List<&2, T.Action>, +z: T.Path, met: Bool) -> {met == True{} : Bool} -> {Guard.hit(xs, z, met) == True{} : Bool}:
  match xs met:
    case _ True{}:
      h => {==}
    case Nil{} False{}:
      h => h
    case +a <> +t False{}:
      h => Empty.absurd({Guard.hit(a <> t, z, False{}) == True{} : Bool}, PathProof.false_ne_true(h))

def edit_met(xs: List<&2, T.Action>, +z: T.Path, met: Bool) -> {met == True{} : Bool} -> {Guard.edit(xs, z, met) == True{} : Bool}:
  match xs met:
    case _ True{}:
      h => {==}
    case Nil{} False{}:
      h => h
    case +a <> +t False{}:
      h => Empty.absurd({Guard.edit(a <> t, z, False{}) == True{} : Bool}, PathProof.false_ne_true(h))

def read_met(xs: List<&2, T.Action>, +z: T.Path, met: Bool) -> {met == True{} : Bool} -> {Guard.read(xs, z, met) == True{} : Bool}:
  match xs met:
    case _ True{}:
      h => {==}
    case Nil{} False{}:
      h => h
    case +a <> +t False{}:
      h => Empty.absurd({Guard.read(a <> t, z, False{}) == True{} : Bool}, PathProof.false_ne_true(h))

def tree_met(xs: List<&2, T.Action>, +root: T.Path, +z: T.Path, +x: T.Ctx, met: Bool) -> {met == True{} : Bool} -> {Guard.tree(xs, root, z, x, met) == True{} : Bool}:
  match xs met:
    case _ True{}:
      h => {==}
    case Nil{} False{}:
      h => h
    case +a <> +t False{}:
      h => Empty.absurd({Guard.tree(a <> t, root, z, x, False{}) == True{} : Bool}, PathProof.false_ne_true(h))

def force_met(xs: List<&2, T.Action>, +root: T.Path, met: Bool) -> {met == True{} : Bool} -> {Guard.force(xs, root, met) == True{} : Bool}:
  match xs met:
    case _ True{}:
      h => {==}
    case Nil{} False{}:
      h => h
    case +a <> +t False{}:
      h => Empty.absurd({Guard.force(a <> t, root, False{}) == True{} : Bool}, PathProof.false_ne_true(h))

def push_to_met(xs: List<&2, T.Action>, +root: T.Path, +b: String, met: Bool) -> {met == True{} : Bool} -> {Guard.push_to(xs, root, b, met) == True{} : Bool}:
  match xs met:
    case _ True{}:
      h => {==}
    case Nil{} False{}:
      h => h
    case +a <> +t False{}:
      h => Empty.absurd({Guard.push_to(a <> t, root, b, False{}) == True{} : Bool}, PathProof.false_ne_true(h))

# ---------------------------------------------------------------------------
# 3. Changes, writes and reads of a path p in the place z

# Path.eq(a, b) gives under(b, a); PathLaws.eq_under gives under(a, b).
def eqsegs_prefix_l(xs: List<&2, String>, ys: List<&2, String>) -> {Path.eq.segs(xs, ys) == True{} : Bool} -> {Path.prefix(xs, ys) == True{} : Bool}:
  match xs ys:
    case Nil{} Nil{}:
      h => {==}
    case Nil{} y <> yt:
      h => {==}
    case x <> xt Nil{}:
      h => h
    case +x <> +xt +y <> +yt:
      +h => PathProof.and_intro(Path.Seg.eq(x, y), Path.prefix(xt, yt),
        PathProof.and_l(Path.Seg.eq(x, y), Path.eq.segs(xt, yt), h),
        eqsegs_prefix_l(xt, yt, PathProof.and_r(Path.Seg.eq(x, y), Path.eq.segs(xt, yt), h)))

def eq_under_r(a: T.Path, b: T.Path) -> {Path.eq(a, b) == True{} : Bool} -> {Path.under(b, a) == True{} : Bool}:
  match a b:
    case T.Path{+ad, +axs} T.Path{+bd, +bxs}:
      +h => PathProof.and_intro(Path.Seg.eq(ad, bd), Path.prefix(axs, bxs),
        PathProof.and_l(Path.Seg.eq(ad, bd), Path.eq.segs(axs, bxs), h),
        eqsegs_prefix_l(axs, bxs, PathProof.and_r(Path.Seg.eq(ad, bd), Path.eq.segs(axs, bxs), h)))

# exactly p is named, and p is in z
def eq_in(+p: T.Path, +q: T.Path, +z: T.Path) -> {Path.under(p, z) == True{} : Bool} -> {Path.eq(p, q) == True{} : Bool} -> {Path.under(q, z) == True{} : Bool}:
  hz => h => PathLaws.under_trans(q, p, z, eq_under_r(p, q, h), hz)

def one_hit(a: T.Action, +p: T.Path, +z: T.Path) -> {Path.under(p, z) == True{} : Bool} -> {Meaning.changes.one(a, p) == True{} : Bool} -> {Guard.hit.one(a, z) == True{} : Bool}:
  match a:
    case T.Write{+q}:
      hz => h => eq_in(p, q, z, hz, h)
    case T.Print{+q}:
      hz => h => eq_in(p, q, z, hz, h)
    case T.Delete{+q}:
      hz => h => eq_in(p, q, z, hz, h)
    case T.MakeDir{+q}:
      hz => h => eq_in(p, q, z, hz, h)
    case T.WriteTree{+q}:
      hz => h => PathLaws.ancestors_comparable(p, q, z, h, hz)
    case T.DeleteTree{+q}:
      hz => h => PathLaws.ancestors_comparable(p, q, z, h, hz)
    case T.MoveFrom{+q}:
      hz => h => PathLaws.ancestors_comparable(p, q, z, h, hz)
    case T.Read{q}:
      hz => h => h
    case T.ReadTree{q}:
      hz => h => h
    case T.ListDir{q}:
      hz => h => h
    case T.HiddenDelete{}:
      hz => h => h
    case T.ChangeDir{q}:
      hz => h => h
    case T.GitRead{}:
      hz => h => h
    case T.GitRef{}:
      hz => h => h
    case T.GitPush{d, f, rf, bl}:
      hz => h => h
    case T.NpmInstall{ps}:
      hz => h => h
    case T.RunScript{n}:
      hz => h => h
    case T.Inert{}:
      hz => h => h
    case T.CdFailed{ps}:
      hz => h => h

def changes_hit(xs: List<&2, T.Action>, +p: T.Path, +z: T.Path, met: Bool) -> {Path.under(p, z) == True{} : Bool} -> {Meaning.changes.list(xs, p) == True{} : Bool} -> {Guard.hit(xs, z, met) == True{} : Bool}:
  match xs met:
    case _ True{}:
      hz => h => {==}
    case Nil{} False{}:
      hz => h => h
    case +a <> +t False{}:
      +hz => h => or_case(Meaning.changes.one(a, p), Meaning.changes.list(t, p), Guard.hit(t, z, Guard.hit.one(a, z)),
        g => hit_met(t, z, Guard.hit.one(a, z), one_hit(a, p, z, hz, g)), changes_hit(t, p, z, Guard.hit.one(a, z), hz), h)

def one_edit(a: T.Action, +p: T.Path, +z: T.Path) -> {Path.under(p, z) == True{} : Bool} -> {Meaning.writes.one(a, p) == True{} : Bool} -> {Guard.edit.one(a, z) == True{} : Bool}:
  match a:
    case T.Write{+q}:
      hz => h => eq_in(p, q, z, hz, h)
    case T.WriteTree{+q}:
      hz => h => eq_in(p, q, z, hz, h)
    case T.MakeDir{q}:
      hz => h => h
    case T.Read{q}:
      hz => h => h
    case T.ReadTree{q}:
      hz => h => h
    case T.ListDir{q}:
      hz => h => h
    case T.Delete{q}:
      hz => h => h
    case T.DeleteTree{q}:
      hz => h => h
    case T.HiddenDelete{}:
      hz => h => h
    case T.MoveFrom{q}:
      hz => h => h
    case T.ChangeDir{q}:
      hz => h => h
    case T.GitRead{}:
      hz => h => h
    case T.GitRef{}:
      hz => h => h
    case T.GitPush{d, f, rf, bl}:
      hz => h => h
    case T.NpmInstall{ps}:
      hz => h => h
    case T.RunScript{n}:
      hz => h => h
    case T.Print{q}:
      hz => h => h
    case T.Inert{}:
      hz => h => h
    case T.CdFailed{ps}:
      hz => h => h

def writes_edit(xs: List<&2, T.Action>, +p: T.Path, +z: T.Path, met: Bool) -> {Path.under(p, z) == True{} : Bool} -> {Meaning.writes.list(xs, p) == True{} : Bool} -> {Guard.edit(xs, z, met) == True{} : Bool}:
  match xs met:
    case _ True{}:
      hz => h => {==}
    case Nil{} False{}:
      hz => h => h
    case +a <> +t False{}:
      +hz => h => or_case(Meaning.writes.one(a, p), Meaning.writes.list(t, p), Guard.edit(t, z, Guard.edit.one(a, z)),
        g => edit_met(t, z, Guard.edit.one(a, z), one_edit(a, p, z, hz, g)), writes_edit(t, p, z, Guard.edit.one(a, z), hz), h)

def one_read(a: T.Action, +p: T.Path, +z: T.Path) -> {Path.under(p, z) == True{} : Bool} -> {Meaning.reads.one(a, p) == True{} : Bool} -> {Guard.read.one(a, z) == True{} : Bool}:
  match a:
    case T.Read{+q}:
      hz => h => eq_in(p, q, z, hz, h)
    case T.ReadTree{+q}:
      hz => h => eq_in(p, q, z, hz, h)
    case T.Write{q}:
      hz => h => h
    case T.Delete{q}:
      hz => h => h
    case T.MakeDir{q}:
      hz => h => h
    case T.WriteTree{q}:
      hz => h => h
    case T.DeleteTree{q}:
      hz => h => h
    case T.MoveFrom{q}:
      hz => h => h
    case T.ListDir{q}:
      hz => h => h
    case T.HiddenDelete{}:
      hz => h => h
    case T.ChangeDir{q}:
      hz => h => h
    case T.GitRead{}:
      hz => h => h
    case T.GitRef{}:
      hz => h => h
    case T.GitPush{d, f, rf, bl}:
      hz => h => h
    case T.NpmInstall{ps}:
      hz => h => h
    case T.RunScript{n}:
      hz => h => h
    case T.Print{q}:
      hz => h => h
    case T.Inert{}:
      hz => h => h
    case T.CdFailed{ps}:
      hz => h => h

def reads_read(xs: List<&2, T.Action>, +p: T.Path, +z: T.Path, met: Bool) -> {Path.under(p, z) == True{} : Bool} -> {Meaning.reads.list(xs, p) == True{} : Bool} -> {Guard.read(xs, z, met) == True{} : Bool}:
  match xs met:
    case _ True{}:
      hz => h => {==}
    case Nil{} False{}:
      hz => h => h
    case +a <> +t False{}:
      +hz => h => or_case(Meaning.reads.one(a, p), Meaning.reads.list(t, p), Guard.read(t, z, Guard.read.one(a, z)),
        g => read_met(t, z, Guard.read.one(a, z), one_read(a, p, z, hz, g)), reads_read(t, p, z, Guard.read.one(a, z), hz), h)

# ---------------------------------------------------------------------------
# One action b of the list is enough

def tree_mem(as1: List<&2, T.Action>, +b: T.Action, +as2: List<&2, T.Action>, +root: T.Path, +z: T.Path, +x: T.Ctx, met: Bool) -> {Guard.tree.one(b, root, z, x) == True{} : Bool} -> {Guard.tree(List.append(&2, T.Action, as1, b <> as2), root, z, x, met) == True{} : Bool}:
  match as1 met:
    case Nil{} True{}:
      h => {==}
    case Nil{} False{}:
      h => tree_met(as2, root, z, x, Guard.tree.one(b, root, z, x), h)
    case +c <> +t True{}:
      h => {==}
    case +c <> +t False{}:
      h => tree_mem(t, b, as2, root, z, x, Guard.tree.one(c, root, z, x), h)

def force_mem(as1: List<&2, T.Action>, +b: T.Action, +as2: List<&2, T.Action>, +root: T.Path, met: Bool) -> {Guard.force.one(b, root) == True{} : Bool} -> {Guard.force(List.append(&2, T.Action, as1, b <> as2), root, met) == True{} : Bool}:
  match as1 met:
    case Nil{} True{}:
      h => {==}
    case Nil{} False{}:
      h => force_met(as2, root, Guard.force.one(b, root), h)
    case +c <> +t True{}:
      h => {==}
    case +c <> +t False{}:
      h => force_mem(t, b, as2, root, Guard.force.one(c, root), h)

def push_mem(as1: List<&2, T.Action>, +a: T.Action, +as2: List<&2, T.Action>, +root: T.Path, +b: String, met: Bool) -> {Guard.push_to.one(a, root, b) == True{} : Bool} -> {Guard.push_to(List.append(&2, T.Action, as1, a <> as2), root, b, met) == True{} : Bool}:
  match as1 met:
    case Nil{} True{}:
      h => {==}
    case Nil{} False{}:
      h => push_to_met(as2, root, b, Guard.push_to.one(a, root, b), h)
    case +c <> +t True{}:
      h => {==}
    case +c <> +t False{}:
      h => push_mem(t, a, as2, root, b, Guard.push_to.one(c, root, b), h)

def elem_mem(r1: List<&2, String>, +b: String, +r2: List<&2, String>) -> {Guard.elem(b, List.append(&2, String, r1, b <> r2)) == True{} : Bool}:
  match r1:
    case Nil{}:
      PathProof.or_l(Path.Seg.eq(b, b), Guard.elem(b, r2), PathProof.seg_refl(b))
    case +h <> +t:
      PathProof.or_r(Path.Seg.eq(h, b), Guard.elem(b, List.append(&2, String, t, b <> r2)), elem_mem(t, b, r2))

# broken for the actions of m, from broken for the list that they are equal to
def as_list(+r: T.Rule, +root: T.Path, +x: T.Ctx, +xs: List<&2, T.Action>, +ys: List<&2, T.Action>) -> {xs == ys : List<&2, T.Action>} -> {Guard.broken(r, root, x, ys) == True{} : Bool} -> {Guard.broken(r, root, x, xs) == True{} : Bool}:
  e => h =>
    %Equal.sym(List<&2, T.Action>, xs, ys, e) : {Guard.broken(r, root, x, _) == True{} : Bool}
    h

def tree_one(+q: T.Path, +root: T.Path, +z: T.Path, +x: T.Ctx) -> {Path.overlaps(q, root) == True{} : Bool} -> {Path.under(q, z) == False{} : Bool} -> {Guard.tree.one(T.DeleteTree{q}, root, z, x) == True{} : Bool}:
  h1 => h2 => PathProof.and_intro(Guard.tree.scope(q, root, x), Bool.not(Path.under(q, z)),
    PathProof.or_l(Path.overlaps(q, root), Bool.or(Path.under(Call.Ctx.cwd(x), root), Path.is_nowhere(Call.Ctx.cwd(x))), h1),
    not_false(Path.under(q, z), h2))

# ---------------------------------------------------------------------------
# The laws

def Laws.rule_nochange_denies(pre, post, root, rs1, rs2, rel, x, m, p, h1, h2):
  in_table(pre, post, root, rs1, T.NoChange{rel}, rs2, x, m,
    changes_hit(Meaning.actions(m), p, Path.child(root, rel), False{}, h2, h1))

def Laws.rule_noedit_denies(pre, post, root, rs1, rs2, rel, x, m, p, h1, h2):
  in_table(pre, post, root, rs1, T.NoEdit{rel}, rs2, x, m,
    writes_edit(Meaning.actions(m), p, Path.child(root, rel), False{}, h2, h1))

def Laws.rule_noread_change_denies(pre, post, root, rs1, rs2, rel, x, m, p, h1, h2):
  in_table(pre, post, root, rs1, T.NoReadOrChange{rel}, rs2, x, m,
    PathProof.or_l(Guard.hit(Meaning.actions(m), Path.child(root, rel), False{}), Guard.read(Meaning.actions(m), Path.child(root, rel), False{}),
      changes_hit(Meaning.actions(m), p, Path.child(root, rel), False{}, h2, h1)))

def Laws.rule_noread_read_denies(pre, post, root, rs1, rs2, rel, x, m, p, h1, h2):
  in_table(pre, post, root, rs1, T.NoReadOrChange{rel}, rs2, x, m,
    PathProof.or_r(Guard.hit(Meaning.actions(m), Path.child(root, rel), False{}), Guard.read(Meaning.actions(m), Path.child(root, rel), False{}),
      reads_read(Meaning.actions(m), p, Path.child(root, rel), False{}, h2, h1)))

def Laws.rule_tree_delete_denies(pre, post, root, rs1, rs2, rel, x, m, as1, q, as2, h1, h2, h3):
  in_table(pre, post, root, rs1, T.TreeDeleteOnlyUnder{rel}, rs2, x, m,
    as_list(T.TreeDeleteOnlyUnder{rel}, root, x, Meaning.actions(m), List.append(&2, T.Action, as1, T.DeleteTree{q} <> as2), h1,
      tree_mem(as1, T.DeleteTree{q}, as2, root, Path.child(root, rel), x, False{}, tree_one(q, root, Path.child(root, rel), x, h2, h3))))

def Laws.rule_hidden_delete_denies(pre, post, root, rs1, rs2, rel, x, m, as1, as2, h):
  in_table(pre, post, root, rs1, T.TreeDeleteOnlyUnder{rel}, rs2, x, m,
    as_list(T.TreeDeleteOnlyUnder{rel}, root, x, Meaning.actions(m), List.append(&2, T.Action, as1, T.HiddenDelete{} <> as2), h,
      tree_mem(as1, T.HiddenDelete{}, as2, root, Path.child(root, rel), x, False{}, {==})))

def Laws.rule_force_push_denies(pre, post, root, rs1, rs2, x, m, as1, dir, refs, blind, as2, h1, h2):
  in_table(pre, post, root, rs1, T.NoForcePush{}, rs2, x, m,
    as_list(T.NoForcePush{}, root, x, Meaning.actions(m), List.append(&2, T.Action, as1, T.GitPush{dir, True{}, refs, blind} <> as2), h1,
      force_mem(as1, T.GitPush{dir, True{}, refs, blind}, as2, root, False{}, PathProof.and_intro(Guard.near(dir, root, blind), True{}, PathProof.or_l(Path.under(dir, root), Bool.and(blind, Path.is_nowhere(dir)), h2), {==}))))

def Laws.rule_push_to_denies(pre, post, root, rs1, rs2, b, x, m, as1, dir, force, r1, r2, blind, as2, h1, h2):
  in_table(pre, post, root, rs1, T.NoPushTo{b}, rs2, x, m,
    as_list(T.NoPushTo{b}, root, x, Meaning.actions(m), List.append(&2, T.Action, as1, T.GitPush{dir, force, List.append(&2, String, r1, b <> r2), blind} <> as2), h1,
      push_mem(as1, T.GitPush{dir, force, List.append(&2, String, r1, b <> r2), blind}, as2, root, b, False{},
        PathProof.and_intro(Guard.near(dir, root, blind), Bool.or(blind, Guard.elem(b, List.append(&2, String, r1, b <> r2))), PathProof.or_l(Path.under(dir, root), Bool.and(blind, Path.is_nowhere(dir)), h2),
          PathProof.or_r(blind, Guard.elem(b, List.append(&2, String, r1, b <> r2)), elem_mem(r1, b, r2))))))

def Laws.rule_blind_push_denies(pre, post, root, rs1, rs2, b, x, m, as1, dir, force, refs, as2, h1, h2):
  in_table(pre, post, root, rs1, T.NoPushTo{b}, rs2, x, m,
    as_list(T.NoPushTo{b}, root, x, Meaning.actions(m), List.append(&2, T.Action, as1, T.GitPush{dir, force, refs, True{}} <> as2), h1,
      push_mem(as1, T.GitPush{dir, force, refs, True{}}, as2, root, b, False{},
        PathProof.and_intro(Guard.near(dir, root, True{}), True{}, h2, {==}))))
