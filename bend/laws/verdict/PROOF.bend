# bend-guard: proofs of LAWS.bend beside this file: each case computes.

import Base
import ../../core/Types.bend as T
import ../../core/Verdict.bend as Verdict
import ./LAWS.bend as Laws

def Laws.allow_or_deny(v):
  match v:
    case T.Allow{}:
      {==}
    case T.Deny{r}:
      {==}

def Laws.both_allows(x, y):
  match x:
    case T.Allow{}:
      {==}
    case T.Deny{r}:
      {==}

def Laws.both_denies(x, y):
  match x:
    case T.Allow{}:
      {==}
    case T.Deny{r}:
      {==}

def Laws.first_reason(r, y):
  {==}
