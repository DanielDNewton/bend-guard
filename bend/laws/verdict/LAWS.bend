# bend-guard: laws of two verdicts taken together. Proven in PROOF.bend.

import Base
import ../../core/Types.bend as T
import ../../core/Verdict.bend as Verdict

# A verdict is an Allow or a Deny. There is no third answer.
law allow_or_deny:
  for v: T.Verdict
  {Verdict.is_allow(v) == Bool.not(Verdict.is_deny(v)) : Bool}

# Two verdicts together allow exactly when each of them allows.
law both_allows:
  for x: T.Verdict
  for y: T.Verdict
  {Verdict.is_allow(Verdict.both(x, y)) == Bool.and(Verdict.is_allow(x), Verdict.is_allow(y)) : Bool}

# Two verdicts together deny exactly when one of them denies.
law both_denies:
  for x: T.Verdict
  for y: T.Verdict
  {Verdict.is_deny(Verdict.both(x, y)) == Bool.or(Verdict.is_deny(x), Verdict.is_deny(y)) : Bool}

# The first Deny gives the reason.
law first_reason:
  for r: String
  for y: T.Verdict
  {Verdict.both(T.Deny{r}, y) == T.Deny{r} : T.Verdict}
