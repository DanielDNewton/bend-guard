# bend-guard's own files: BEND_RULES.md of the project, which only the user
# writes, and the folder with the approved rules, the copies and the log.

import Base
import ./Types.bend as T
import ./Path.bend as Path
import ./Call.bend as Call

def rules_file(x: T.Ctx) -> T.Path:
  Path.child(Call.Ctx.root(x), "BEND_RULES.md")

def folder(x: T.Ctx) -> T.Path:
  Call.Ctx.state(x)

# p is one of them, or in the folder
def own(+x: T.Ctx, +p: T.Path) -> Bool:
  Bool.or(Path.under(p, rules_file(x)), Path.under(p, folder(x)))
