# bend-guard: laws of variables in a shell text. What the lexer does with a whole text
# is not a law: the test cases in tests/ show it. Proven in PROOF.bend.

import Base
import ../../core/Types.bend as T
import ../../core/Lex.bend as Lex

# A variable that is set has exactly the value that it was set to.
law var_set_get:
  for +e: List<&2, T.Arg>
  for +n: String
  for +v: String
  {Lex.var.get(Lex.var.set(e, n, v), n) == Some{v} : Maybe<&2, String>}

# A variable that is forgotten has no value.
law var_del_get:
  for +e: List<&2, T.Arg>
  for +n: String
  {Lex.var.get(Lex.var.del(e, n), n) == None{} : Maybe<&2, String>}

# A value joins the word in progress (which is held in reverse) in order and unchanged.
law var_ins_value:
  for +v: String
  for +cur: String
  {String.reverse(Lex.var.ins(v, cur)) == String.append(String.reverse(cur), v) : String}

# One example of the whole way: D=src; cat "$D/app.ts" gives the same commands as the text
# with src written out, whatever other variables e there are.
law subst_quoted:
  for +e: List<&2, T.Arg>
  for +h: String
  {Lex.commands(False{}, e, h, "D=src; cat \"$D/app.ts\"") == Lex.commands(False{}, e, h, "D=src; cat \"src/app.ts\"") : Maybe<&2, List<&2, Lex.Cmd>>}
