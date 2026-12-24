# bend-guard: proofs of LAWS.bend beside this file. A name is equal to itself
# (PathProof.seg_refl), and whether another entry has the name decides each step.

import Base
import ../../core/Types.bend as T
import ../../core/Path.bend as Path
import ../../core/Lex.bend as Lex
import ../path/PROOF.bend as PathProof
import ./LAWS.bend as Laws

# String.reverse.go(xs, ys) is xs reversed with ys behind it, and String.append can be
# cut anywhere: two inductions over the text.
def app_assoc(a: String, +b: String, +c: String) -> {String.append(String.append(a, b), c) == String.append(a, String.append(b, c)) : String}:
  match a:
    case SNil{}:
      {==}
    case SCon{+h, +t}:
      %app_assoc(t, b, c) : {SCon{h, String.append(String.append(t, b), c)} == SCon{h, _} : String}
      {==}

def app_nil(a: String) -> {String.append(a, "") == a : String}:
  match a:
    case SNil{}:
      {==}
    case SCon{+h, +t}:
      %app_nil(t) : {SCon{h, String.append(t, "")} == SCon{h, _} : String}
      {==}

# one step of rev_app
def rev_app.cons(+h: Char, +t: String, +ys: String, e: {String.reverse.go(t, SCon{h, ""}) == String.append(String.reverse.go(t, ""), SCon{h, ""}) : String}) -> {String.append(String.reverse.go(t, ""), SCon{h, ys}) == String.append(String.reverse.go(t, SCon{h, ""}), ys) : String}:
  %Equal.sym(String, String.reverse.go(t, SCon{h, ""}), String.append(String.reverse.go(t, ""), SCon{h, ""}), e) : {String.append(String.reverse.go(t, ""), SCon{h, ys}) == String.append(_, ys) : String}
  Equal.sym(String, String.append(String.append(String.reverse.go(t, ""), SCon{h, ""}), ys), String.append(String.reverse.go(t, ""), SCon{h, ys}), app_assoc(String.reverse.go(t, ""), SCon{h, ""}, ys))

def rev_app(xs: String, +ys: String) -> {String.reverse.go(xs, ys) == String.append(String.reverse.go(xs, ""), ys) : String}:
  match xs:
    case SNil{}:
      {==}
    case SCon{+h, +t}:
      Equal.trans(String, String.reverse.go(t, SCon{h, ys}), String.append(String.reverse.go(t, ""), SCon{h, ys}), String.append(String.reverse.go(t, SCon{h, ""}), ys),
        rev_app(t, SCon{h, ys}),
        rev_app.cons(h, t, ys, rev_app(t, SCon{h, ""})))

# one step of rev_rev
def rev_rev.cons(+h: Char, +acc: String, +t: String, e: {String.reverse.go(acc, SCon{h, ""}) == String.append(String.reverse.go(acc, ""), SCon{h, ""}) : String}) -> {String.append(String.reverse.go(acc, SCon{h, ""}), t) == String.append(String.reverse.go(acc, ""), SCon{h, t}) : String}:
  %Equal.sym(String, String.reverse.go(acc, SCon{h, ""}), String.append(String.reverse.go(acc, ""), SCon{h, ""}), e) : {String.append(_, t) == String.append(String.reverse.go(acc, ""), SCon{h, t}) : String}
  app_assoc(String.reverse.go(acc, ""), SCon{h, ""}, t)

def Laws.var_set_get(e, n, v):
  %Equal.sym(Bool, Path.Seg.eq(n, n), True{}, PathProof.seg_refl(n)) : {Lex.var.get.k(_, v, Lex.var.get(Lex.var.del(e, n), n)) == Some{v} : Maybe<&2, String>}
  {==}

def del_get.no(-k: String, -v: String, -t: List<&2, T.Arg>, -n: String, ih: {Lex.var.get(Lex.var.del(t, n), n) == None{} : Maybe<&2, String>}, e: {Path.Seg.eq(k, n) == False{} : Bool}) -> {Lex.var.get.k(Path.Seg.eq(k, n), v, Lex.var.get(Lex.var.del(t, n), n)) == None{} : Maybe<&2, String>}:
  %Equal.sym(Bool, Path.Seg.eq(k, n), False{}, e) : {Lex.var.get.k(_, v, Lex.var.get(Lex.var.del(t, n), n)) == None{} : Maybe<&2, String>}
  ih

# one entry k of the table: whether it is dropped (c) decides the step
def del_get.fin(c: Bool, -k: String, -v: String, -t: List<&2, T.Arg>, -n: String, ih: {Lex.var.get(Lex.var.del(t, n), n) == None{} : Maybe<&2, String>}) -> {Path.Seg.eq(k, n) == c : Bool} -> {Lex.var.get(Lex.var.del.k(c, T.Arg{k, v}, Lex.var.del(t, n)), n) == None{} : Maybe<&2, String>}:
  match c:
    case True{}:
      e => ih
    case False{}:
      e => del_get.no(k, v, t, n, ih, e)

def Laws.var_del_get(e, n):
  match e:
    case Nil{}:
      {==}
    case Con{T.Arg{+k, v}, +t}:
      del_get.fin(Path.Seg.eq(k, n), k, v, t, n, Laws.var_del_get(t, n))({==})

# ins(v, cur) is reverse(v) with cur behind it, so its reverse is the reverse of cur with
# v behind it.
def rev_rev(xs: String, +acc: String) -> {String.reverse.go(String.reverse.go(xs, acc), "") == String.append(String.reverse.go(acc, ""), xs) : String}:
  match xs:
    case SNil{}:
      Equal.sym(String, String.append(String.reverse.go(acc, ""), ""), String.reverse.go(acc, ""), app_nil(String.reverse.go(acc, "")))
    case SCon{+h, +t}:
      Equal.trans(String, String.reverse.go(String.reverse.go(t, SCon{h, acc}), ""), String.append(String.reverse.go(SCon{h, acc}, ""), t), String.append(String.reverse.go(acc, ""), SCon{h, t}),
        rev_rev(t, SCon{h, acc}),
        rev_rev.cons(h, acc, t, rev_app(acc, SCon{h, ""})))

def Laws.var_ins_value(v, cur):
  %rev_app(v, cur) : {String.reverse.go(_, "") == String.append(String.reverse.go(cur, ""), v) : String}
  rev_rev(v, cur)

def Laws.subst_quoted(e, h):
  {==}
