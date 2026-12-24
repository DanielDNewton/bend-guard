# bend-guard: proofs of laws/repair/LAWS.bend. The laws speak of equal versions
# and Repair.same compares stamps with String.eq, so first: String.eq says True
# exactly for equal strings, by induction on the bits of a char and on the string.

import Base
import ../../core/Repair.bend as Repair
import ./LAWS.bend as Laws

# ---------------------------------------------------------------------------
# Cmp

def EqT(c: Cmp) -> Type:
  match c:
    case LT{}:
      Unit
    case EQ{}:
      Empty
    case GT{}:
      Unit

def lt_ne_eq(e: {LT{} == EQ{} : Cmp}) -> Empty:
  %e : EqT(_)
  Unit{}

def gt_ne_eq(e: {GT{} == EQ{} : Cmp}) -> Empty:
  %e : EqT(_)
  Unit{}

def BoolT(b: Bool) -> Type:
  match b:
    case True{}:
      Empty
    case False{}:
      Unit

def false_ne_true(e: {False{} == True{} : Bool}) -> Empty:
  %e : BoolT(_)
  Unit{}

def cmp_eq(c: Cmp) -> {Cmp.is_eq(c) == True{} : Bool} -> {c == EQ{} : Cmp}:
  match c:
    case LT{}:
      h => Empty.absurd({LT{} == EQ{} : Cmp}, false_ne_true(h))
    case EQ{}:
      h => {==}
    case GT{}:
      h => Empty.absurd({GT{} == EQ{} : Cmp}, false_ne_true(h))

# ---------------------------------------------------------------------------
# Word.cmp

def bit_sound(a: Bool, b: Bool) -> {Bool.cmp(a, b) == EQ{} : Cmp} -> {a == b : Bool}:
  match a b:
    case False{} False{}:
      h => {==}
    case False{} True{}:
      h => Empty.absurd({False{} == True{} : Bool}, lt_ne_eq(h))
    case True{} False{}:
      h => Empty.absurd({True{} == False{} : Bool}, gt_ne_eq(h))
    case True{} True{}:
      h => {==}

def bit_refl(a: Bool) -> {Bool.cmp(a, a) == EQ{} : Cmp}:
  match a:
    case False{}:
      {==}
    case True{}:
      {==}

def word_sound.fin(c: Cmp, -p: Nat, +x: Bool, +y: Bool, -s: Word(p), -t: Word(p)) -> ({c == EQ{} : Cmp} -> {s == t : Word(p)}) -> {Word.cmp.fin(x, y, c) == EQ{} : Cmp} -> {WCon{x, s} == WCon{y, t} : Word(1n+p)}:
  match c:
    case LT{}:
      rec => h => Empty.absurd({WCon{x, s} == WCon{y, t} : Word(1n+p)}, lt_ne_eq(h))
    case EQ{}:
      rec => h =>
        %rec({==}) : {WCon{x, s} == WCon{y, _} : Word(1n+p)}
        %bit_sound(x, y, h) : {WCon{x, s} == WCon{_, s} : Word(1n+p)}
        {==}
    case GT{}:
      rec => h => Empty.absurd({WCon{x, s} == WCon{y, t} : Word(1n+p)}, gt_ne_eq(h))

def word_sound(n: Nat, a: Word(n), b: Word(n)) -> {Word.cmp(n, a, b) == EQ{} : Cmp} -> {a == b : Word(n)}:
  match n:
    case 0n:
      match a b:
        case WNil{} WNil{}:
          h => {==}
    case 1n++p:
      match a b:
        case WCon{+x, +s} WCon{+y, +t}:
          word_sound.fin(Word.cmp(p, s, t), p, x, y, s, t, word_sound(p, s, t))

def word_refl(n: Nat, a: Word(n)) -> {Word.cmp(n, a, a) == EQ{} : Cmp}:
  match n:
    case 0n:
      {==}
    case 1n++p:
      match a:
        case WCon{+x, +s}:
          %Equal.sym(Cmp, Word.cmp(p, s, s), EQ{}, word_refl(p, s)) : {Word.cmp.fin(x, x, _) == EQ{} : Cmp}
          bit_refl(x)

def u32_sound(a: U32, b: U32) -> {U32.cmp(a, b) == EQ{} : Cmp} -> {a == b : U32}:
  match a b:
    case U32{+x} U32{+y}:
      h => Equal.cong(Word(32n), U32, w => U32{w}, x, y, word_sound(32n, x, y, h))

def u32_refl(a: U32) -> {U32.cmp(a, a) == EQ{} : Cmp}:
  match a:
    case U32{+x}:
      word_refl(32n, x)

# ---------------------------------------------------------------------------
# String.order

# The order so far decides unless it is EQ.
def order_start(a: String, b: String, c: Cmp) -> {String.order.go(a, b, c) == EQ{} : Cmp} -> {c == EQ{} : Cmp}:
  match a b c:
    case _ _ EQ{}:
      h => {==}
    case SNil{} SNil{} LT{}:
      h => h
    case SNil{} SCon{y, t} LT{}:
      h => h
    case SCon{Chr{x}, s} SNil{} LT{}:
      h => h
    case SCon{Chr{x}, s} SCon{Chr{y}, t} LT{}:
      h => h
    case SNil{} SNil{} GT{}:
      h => h
    case SNil{} SCon{y, t} GT{}:
      h => h
    case SCon{Chr{x}, s} SNil{} GT{}:
      h => h
    case SCon{Chr{x}, s} SCon{Chr{y}, t} GT{}:
      h => h

def order_sound.fin(+x: U32, +y: U32, +s: String, +t: String,
  rec: {String.order.go(s, t, EQ{}) == EQ{} : Cmp} -> {s == t : String},
  +h: {String.order.go(s, t, U32.cmp(x, y)) == EQ{} : Cmp},
  +e: {U32.cmp(x, y) == EQ{} : Cmp}) -> {SCon{Chr{x}, s} == SCon{Chr{y}, t} : String}:
  %u32_sound(x, y, e) : {SCon{Chr{x}, s} == SCon{Chr{_}, t} : String}
  %rec(Equal.trans(Cmp, String.order.go(s, t, EQ{}), String.order.go(s, t, U32.cmp(x, y)), EQ{},
    Equal.cong(Cmp, Cmp, c => String.order.go(s, t, c), EQ{}, U32.cmp(x, y), Equal.sym(Cmp, U32.cmp(x, y), EQ{}, e)), h)) : {SCon{Chr{x}, s} == SCon{Chr{x}, _} : String}
  {==}

def order_sound(a: String, b: String) -> {String.order.go(a, b, EQ{}) == EQ{} : Cmp} -> {a == b : String}:
  match a b:
    case SNil{} SNil{}:
      h => {==}
    case SNil{} SCon{y, t}:
      h => Empty.absurd({SNil{} == SCon{y, t} : String}, lt_ne_eq(h))
    case SCon{x, s} SNil{}:
      h => Empty.absurd({SCon{x, s} == SNil{} : String}, gt_ne_eq(h))
    case SCon{Chr{+x}, +s} SCon{Chr{+y}, +t}:
      +h => order_sound.fin(x, y, s, t, order_sound(s, t), h, order_start(s, t, U32.cmp(x, y), h))

def order_refl(a: String) -> {String.order.go(a, a, EQ{}) == EQ{} : Cmp}:
  match a:
    case SNil{}:
      {==}
    case SCon{Chr{+x}, +s}:
      %Equal.sym(Cmp, U32.cmp(x, x), EQ{}, u32_refl(x)) : {String.order.go(s, s, _) == EQ{} : Cmp}
      order_refl(s)

# ---------------------------------------------------------------------------
# Repair.same

def same_sound(a: Maybe<&2, String>, b: Maybe<&2, String>) -> {Repair.same(a, b) == True{} : Bool} -> {a == b : Maybe<&2, String>}:
  match a b:
    case None{} None{}:
      h => {==}
    case None{} Some{y}:
      h => Empty.absurd({None{} == Some{y} : Maybe<&2, String>}, false_ne_true(h))
    case Some{x} None{}:
      h => Empty.absurd({Some{x} == None{} : Maybe<&2, String>}, false_ne_true(h))
    case Some{+x} Some{+y}:
      h => Equal.cong(String, Maybe<&2, String>, s => Some{s}, x, y, order_sound(x, y, cmp_eq(String.order(x, y), h)))

def same_refl(a: Maybe<&2, String>) -> {Repair.same(a, a) == True{} : Bool}:
  match a:
    case None{}:
      {==}
    case Some{+x}:
      %Equal.sym(Cmp, String.order(x, x), EQ{}, order_refl(x)) : {Cmp.is_eq(_) == True{} : Bool}
      {==}

# ---------------------------------------------------------------------------
# The laws

def mend_restores(t: Maybe<&2, String>, n: Maybe<&2, String>) -> {Repair.apply(Repair.steps.mend(t, n), n) == t : Maybe<&2, String>}:
  match t n:
    case None{} None{}:
      {==}
    case None{} Some{y}:
      {==}
    case Some{x} None{}:
      {==}
    case Some{x} Some{y}:
      {==}

# p and q: the answers of Repair.same for n with t and for n with b.
def right(p: Bool, q: Bool, +t: Maybe<&2, String>, -b: Maybe<&2, String>, +n: Maybe<&2, String>) -> ({p == True{} : Bool} -> {n == t : Maybe<&2, String>}) -> ({q == True{} : Bool} -> {n == b : Maybe<&2, String>}) -> Either<{Repair.apply(Repair.steps.if(Bool.or(p, q), t, n), n) == t : Maybe<&2, String>}, {Repair.apply(Repair.steps.if(Bool.or(p, q), t, n), n) == b : Maybe<&2, String>}>:
  match p q:
    case True{} _:
      nt => nb => Inl{nt({==})}
    case False{} True{}:
      nt => nb => Inr{nb({==})}
    case False{} False{}:
      nt => nb => Inl{mend_restores(t, n)}

def restores(p: Bool, q: Bool, +t: Maybe<&2, String>, -b: Maybe<&2, String>, +n: Maybe<&2, String>) -> ({p == True{} : Bool} -> {n == t : Maybe<&2, String>}) -> ({q == True{} : Bool} -> {n == b : Maybe<&2, String>}) -> ({n == b : Maybe<&2, String>} -> Empty) -> {Repair.apply(Repair.steps.if(Bool.or(p, q), t, n), n) == t : Maybe<&2, String>}:
  match p q:
    case True{} _:
      nt => nb => changed => nt({==})
    case False{} True{}:
      nt => nb => changed => Empty.absurd({n == t : Maybe<&2, String>}, changed(nb({==})))
    case False{} False{}:
      nt => nb => changed => mend_restores(t, n)

def Laws.repair_restores(t, b, n, changed):
  restores(Repair.same(n, t), Repair.same(n, b), t, b, n, same_sound(n, t), same_sound(n, b), changed)

def never_worse(leave: Bool, +t: Maybe<&2, String>, +n: Maybe<&2, String>) -> Either<{Repair.apply(Repair.steps.if(leave, t, n), n) == t : Maybe<&2, String>}, {Repair.apply(Repair.steps.if(leave, t, n), n) == n : Maybe<&2, String>}>:
  match leave:
    case True{}:
      Inr{{==}}
    case False{}:
      Inl{mend_restores(t, n)}

def Laws.repair_never_worse(t, b, n):
  never_worse(Bool.or(Repair.same(n, t), Repair.same(n, b)), t, n)

def leaves(p: Bool, -t: Maybe<&2, String>, -n: Maybe<&2, String>) -> {Repair.steps.if(Bool.or(p, True{}), t, n) == [] : List<&2, Repair.Step>}:
  match p:
    case True{}:
      {==}
    case False{}:
      {==}

def Laws.repair_leaves_others(t, b, n, unchanged):
  %unchanged : {Repair.steps(t, _, n) == [] : List<&2, Repair.Step>}
  %Equal.sym(Bool, Repair.same(n, n), True{}, same_refl(n)) : {Repair.steps.if(Bool.or(Repair.same(n, t), _), t, n) == [] : List<&2, Repair.Step>}
  leaves(Repair.same(n, t), t, n)

def Laws.repair_leaves_approved(t, b, n, approved):
  %approved : {Repair.steps(_, b, n) == [] : List<&2, Repair.Step>}
  %Equal.sym(Bool, Repair.same(n, n), True{}, same_refl(n)) : {Repair.steps.if(Bool.or(_, Repair.same(n, b)), n, n) == [] : List<&2, Repair.Step>}
  {==}

def loses_nothing(leave: Bool, t: Maybe<&2, String>, -v: String) -> {Repair.kept(Repair.steps.if(leave, t, Some{v})) == True{} : Bool}:
  match leave t:
    case True{} _:
      {==}
    case False{} None{}:
      {==}
    case False{} Some{x}:
      {==}

def Laws.repair_loses_nothing(t, b, v):
  loses_nothing(Bool.or(Repair.same(Some{v}, t), Repair.same(Some{v}, b)), t, v)

def settles(leave: Bool, +t: Maybe<&2, String>, +b: Maybe<&2, String>, +n: Maybe<&2, String>) -> {leave == Bool.or(Repair.same(n, t), Repair.same(n, b)) : Bool} -> {Repair.steps(t, b, Repair.apply(Repair.steps.if(leave, t, n), n)) == [] : List<&2, Repair.Step>}:
  match leave:
    case True{}:
      e =>
        %e : {Repair.steps.if(_, t, n) == [] : List<&2, Repair.Step>}
        {==}
    case False{}:
      e =>
        %Equal.sym(Maybe<&2, String>, Repair.apply(Repair.steps.mend(t, n), n), t, mend_restores(t, n)) : {Repair.steps(t, b, _) == [] : List<&2, Repair.Step>}
        Laws.repair_leaves_approved(t, b, t, {==})

def Laws.repair_settles(t, b, n):
  settles(Bool.or(Repair.same(n, t), Repair.same(n, b)), t, b, n, {==})

def Laws.repair_project(ps):
  match ps:
    case Nil{}:
      Unit{}
    case Laws.Place{+t, +b, +n} <> r:
      (right(Repair.same(n, t), Repair.same(n, b), t, b, n, same_sound(n, t), same_sound(n, b)), Laws.repair_project(r))
