# bend-guard: laws of the rules. Each holds for every table of rules, wherever the
# rule stands in it (pre, post: other projects; rs1, rs2: other rules of the same
# project), for every meaning m, and wherever the shell is (x). Of a call that was
# not understood in full, m holds the parts that were. Proven in PROOF.bend.

import Base
import ../../core/Types.bend as T
import ../../core/Verdict.bend as Verdict
import ../../core/Path.bend as Path
import ../../core/Meaning.bend as Meaning
import ../../core/Guard.bend as Guard

# NoChange{rel}: a call that changes rel, or anything in it, is refused.
law rule_nochange_denies:
  for +pre: List<&2, T.Project>
  for +post: List<&2, T.Project>
  for +root: T.Path
  for +rs1: List<&2, T.Rule>
  for +rs2: List<&2, T.Rule>
  for +rel: String
  for +x: T.Ctx
  for +m: T.Meaning
  for +p: T.Path
  for h1: {Meaning.changes(m, p) == True{} : Bool}
  for h2: {Path.under(p, Path.child(root, rel)) == True{} : Bool}
  {Verdict.is_deny(Guard.run_m(List.append(&2, T.Project, pre, T.Project{root, List.append(&2, T.Rule, rs1, T.NoChange{rel} <> rs2)} <> post), x, m)) == True{} : Bool}

# NoEdit{rel}: a call that writes rel, or something in it, is refused.
law rule_noedit_denies:
  for +pre: List<&2, T.Project>
  for +post: List<&2, T.Project>
  for +root: T.Path
  for +rs1: List<&2, T.Rule>
  for +rs2: List<&2, T.Rule>
  for +rel: String
  for +x: T.Ctx
  for +m: T.Meaning
  for +p: T.Path
  for h1: {Meaning.writes(m, p) == True{} : Bool}
  for h2: {Path.under(p, Path.child(root, rel)) == True{} : Bool}
  {Verdict.is_deny(Guard.run_m(List.append(&2, T.Project, pre, T.Project{root, List.append(&2, T.Rule, rs1, T.NoEdit{rel} <> rs2)} <> post), x, m)) == True{} : Bool}

# NoReadOrChange{rel}: a call that changes rel, or anything in it, is refused.
law rule_noread_change_denies:
  for +pre: List<&2, T.Project>
  for +post: List<&2, T.Project>
  for +root: T.Path
  for +rs1: List<&2, T.Rule>
  for +rs2: List<&2, T.Rule>
  for +rel: String
  for +x: T.Ctx
  for +m: T.Meaning
  for +p: T.Path
  for h1: {Meaning.changes(m, p) == True{} : Bool}
  for h2: {Path.under(p, Path.child(root, rel)) == True{} : Bool}
  {Verdict.is_deny(Guard.run_m(List.append(&2, T.Project, pre, T.Project{root, List.append(&2, T.Rule, rs1, T.NoReadOrChange{rel} <> rs2)} <> post), x, m)) == True{} : Bool}

# NoReadOrChange{rel}: a call that reads rel, or a file or folder in it, is refused.
law rule_noread_read_denies:
  for +pre: List<&2, T.Project>
  for +post: List<&2, T.Project>
  for +root: T.Path
  for +rs1: List<&2, T.Rule>
  for +rs2: List<&2, T.Rule>
  for +rel: String
  for +x: T.Ctx
  for +m: T.Meaning
  for +p: T.Path
  for h1: {Meaning.reads(m, p) == True{} : Bool}
  for h2: {Path.under(p, Path.child(root, rel)) == True{} : Bool}
  {Verdict.is_deny(Guard.run_m(List.append(&2, T.Project, pre, T.Project{root, List.append(&2, T.Rule, rs1, T.NoReadOrChange{rel} <> rs2)} <> post), x, m)) == True{} : Bool}

# TreeDeleteOnlyUnder{rel}: a call that deletes a folder with everything in it is
# refused when the folder is in the project, or the project in it, and it is not in rel.
law rule_tree_delete_denies:
  for +pre: List<&2, T.Project>
  for +post: List<&2, T.Project>
  for +root: T.Path
  for +rs1: List<&2, T.Rule>
  for +rs2: List<&2, T.Rule>
  for +rel: String
  for +x: T.Ctx
  for +m: T.Meaning
  for +as1: List<&2, T.Action>
  for +q: T.Path
  for +as2: List<&2, T.Action>
  for h1: {Meaning.actions(m) == List.append(&2, T.Action, as1, T.DeleteTree{q} <> as2) : List<&2, T.Action>}
  for h2: {Path.overlaps(q, root) == True{} : Bool}
  for h3: {Path.under(q, Path.child(root, rel)) == False{} : Bool}
  {Verdict.is_deny(Guard.run_m(List.append(&2, T.Project, pre, T.Project{root, List.append(&2, T.Rule, rs1, T.TreeDeleteOnlyUnder{rel} <> rs2)} <> post), x, m)) == True{} : Bool}

# TreeDeleteOnlyUnder: a command that could not be read is refused when a recursive
# delete was seen in its text.
law rule_hidden_delete_denies:
  for +pre: List<&2, T.Project>
  for +post: List<&2, T.Project>
  for +root: T.Path
  for +rs1: List<&2, T.Rule>
  for +rs2: List<&2, T.Rule>
  for +rel: String
  for +x: T.Ctx
  for +m: T.Meaning
  for +as1: List<&2, T.Action>
  for +as2: List<&2, T.Action>
  for h: {Meaning.actions(m) == List.append(&2, T.Action, as1, T.HiddenDelete{} <> as2) : List<&2, T.Action>}
  {Verdict.is_deny(Guard.run_m(List.append(&2, T.Project, pre, T.Project{root, List.append(&2, T.Rule, rs1, T.TreeDeleteOnlyUnder{rel} <> rs2)} <> post), x, m)) == True{} : Bool}

# NoForcePush: a forced push from a folder of the project is refused.
law rule_force_push_denies:
  for +pre: List<&2, T.Project>
  for +post: List<&2, T.Project>
  for +root: T.Path
  for +rs1: List<&2, T.Rule>
  for +rs2: List<&2, T.Rule>
  for +x: T.Ctx
  for +m: T.Meaning
  for +as1: List<&2, T.Action>
  for +dir: T.Path
  for +refs: List<&2, String>
  for +blind: Bool
  for +as2: List<&2, T.Action>
  for h1: {Meaning.actions(m) == List.append(&2, T.Action, as1, T.GitPush{dir, True{}, refs, blind} <> as2) : List<&2, T.Action>}
  for h2: {Path.under(dir, root) == True{} : Bool}
  {Verdict.is_deny(Guard.run_m(List.append(&2, T.Project, pre, T.Project{root, List.append(&2, T.Rule, rs1, T.NoForcePush{} <> rs2)} <> post), x, m)) == True{} : Bool}

# NoPushTo{b}: a push from a folder of the project that names the branch b is refused.
law rule_push_to_denies:
  for +pre: List<&2, T.Project>
  for +post: List<&2, T.Project>
  for +root: T.Path
  for +rs1: List<&2, T.Rule>
  for +rs2: List<&2, T.Rule>
  for +b: String
  for +x: T.Ctx
  for +m: T.Meaning
  for +as1: List<&2, T.Action>
  for +dir: T.Path
  for +force: Bool
  for +r1: List<&2, String>
  for +r2: List<&2, String>
  for +blind: Bool
  for +as2: List<&2, T.Action>
  for h1: {Meaning.actions(m) == List.append(&2, T.Action, as1, T.GitPush{dir, force, List.append(&2, String, r1, b <> r2), blind} <> as2) : List<&2, T.Action>}
  for h2: {Path.under(dir, root) == True{} : Bool}
  {Verdict.is_deny(Guard.run_m(List.append(&2, T.Project, pre, T.Project{root, List.append(&2, T.Rule, rs1, T.NoPushTo{b} <> rs2)} <> post), x, m)) == True{} : Bool}

# NoPushTo: a push from a folder of the project, or from one that is not known, is refused
# when it neither shows its branch nor lets git's hook see it.
law rule_blind_push_denies:
  for +pre: List<&2, T.Project>
  for +post: List<&2, T.Project>
  for +root: T.Path
  for +rs1: List<&2, T.Rule>
  for +rs2: List<&2, T.Rule>
  for +b: String
  for +x: T.Ctx
  for +m: T.Meaning
  for +as1: List<&2, T.Action>
  for +dir: T.Path
  for +force: Bool
  for +refs: List<&2, String>
  for +as2: List<&2, T.Action>
  for h1: {Meaning.actions(m) == List.append(&2, T.Action, as1, T.GitPush{dir, force, refs, True{}} <> as2) : List<&2, T.Action>}
  for h2: {Bool.or(Path.under(dir, root), Path.is_nowhere(dir)) == True{} : Bool}
  {Verdict.is_deny(Guard.run_m(List.append(&2, T.Project, pre, T.Project{root, List.append(&2, T.Rule, rs1, T.NoPushTo{b} <> rs2)} <> post), x, m)) == True{} : Bool}
