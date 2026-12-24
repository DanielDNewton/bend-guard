# bend-guard: the law that ties the other laws to real calls. Proven in PROOF.bend.

import Base
import ../../core/Types.bend as T
import ../../core/Call.bend as Call
import ../../core/Guard.bend as Guard
import ../../base/Policy.bend as Policy

# The answer to a call is the policy, applied to what the call does and to the rules
# that came with it. So what the laws say of every table and every meaning holds for
# every call.
law run_is_translator_then_policy:
  for +c: T.Call
  {Policy.Policy.decide(c) == Guard.run_m(Call.table(c), Call.ctx(c), Policy.Policy.meaning(c)) : T.Verdict}
