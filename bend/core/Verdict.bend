# bend-guard: two verdicts taken together. Laws: laws/verdict.

import Base
import ./Types.bend as T

# allowed when both allow; the first Deny gives the reason
def both(x: T.Verdict, y: T.Verdict) -> T.Verdict:
  match x:
    case T.Allow{}:
      y
    case T.Deny{r}:
      T.Deny{r}

def is_allow(v: T.Verdict) -> Bool:
  match v:
    case T.Allow{}:
      True{}
    case T.Deny{r}:
      False{}

def is_deny(v: T.Verdict) -> Bool:
  match v:
    case T.Allow{}:
      False{}
    case T.Deny{r}:
      True{}
