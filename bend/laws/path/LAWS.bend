# bend-guard: laws of paths. under(p, root): p is root or in it. overlaps(p, q): one is
# under the other. Proven in PROOF.bend.

import Base
import ../../core/Types.bend as T
import ../../core/Path.bend as Path

# Every path is under itself.
law under_refl:
  for +p: T.Path
  {Path.under(p, p) == True{} : Bool}

# The path of a rule is in its project, whatever the rule says.
law under_child:
  for +p: T.Path
  for x: String
  {Path.under(Path.child(p, x), p) == True{} : Bool}

# What is under b is under everything that b is under.
law under_trans:
  for a: T.Path
  for b: T.Path
  for c: T.Path
  for +h1: {Path.under(a, b) == True{} : Bool}
  for +h2: {Path.under(b, c) == True{} : Bool}
  {Path.under(a, c) == True{} : Bool}

# If p overlaps q, then q overlaps p.
law overlaps_sym:
  for +a: T.Path
  for +b: T.Path
  {Path.overlaps(a, b) == Path.overlaps(b, a) : Bool}

# A path under b overlaps b.
law under_overlaps:
  for +a: T.Path
  for +b: T.Path
  for h: {Path.under(a, b) == True{} : Bool}
  {Path.overlaps(a, b) == True{} : Bool}

# Equal paths: the first is under the second.
law eq_under:
  for a: T.Path
  for b: T.Path
  for +h: {Path.eq(a, b) == True{} : Bool}
  {Path.under(a, b) == True{} : Bool}

# Two folders that both contain p are nested one in the other.
law ancestors_comparable:
  for p: T.Path
  for a: T.Path
  for b: T.Path
  for +h1: {Path.under(p, a) == True{} : Bool}
  for +h2: {Path.under(p, b) == True{} : Bool}
  {Path.overlaps(a, b) == True{} : Bool}

# A path that was read has no part that is empty, "." or "..". Path.norm looks for such parts
# at its end, and a path that has one counts as not known.
law norm_clean:
  for cwd: String
  for +home: String
  for raw: String
  for p: T.Path
  for h: {Path.norm(cwd, home, raw) == Some{p} : Maybe<&2, T.Path>}
  {Path.clean(p) == True{} : Bool}

# rel names a place from the folder: it starts with no /, ~ or drive, and no part of it
# is ".."
def is_plain(xs: List<&2, String>) -> Bool:
  match xs:
    case Nil{}:
      False{}
    case +h <> t:
      Bool.and(Bool.not(String.is_empty(h)), Bool.and(Bool.not(String.eq(h, "~")), Bool.not(Path.second_colon(h))))

def no_up(xs: List<&2, String>) -> Bool:
  match xs:
    case Nil{}:
      True{}
    case h <> t:
      Bool.and(Bool.not(Path.is_up(h)), no_up(t))

# The path of a rule is read as the paths in a call are: from the folder p, the text rel
# names the same place in a call as in a rule of the project p.
law rule_path_as_read:
  for +p: T.Path
  for +rel: String
  for +ux: Bool
  for +home: Maybe<&2, T.Path>
  for h1: {Path.bad(rel) == False{} : Bool}
  for h2: {is_plain(Path.split(rel)) == True{} : Bool}
  for h3: {no_up(Path.split(rel)) == True{} : Bool}
  {Path.read(rel, ux, Some{p}, home) == Some{Path.child(p, rel)} : Maybe<&2, T.Path>}
