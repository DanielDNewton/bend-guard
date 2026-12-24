# bend-guard: what the policy takes from a call besides its meaning: a few
# places, and the table with the rules of the project.

import Base
import ./Types.bend as T
import ./Path.bend as Path

def Ctx.root(x: T.Ctx) -> T.Path:
  match x:
    case T.Ctx{root, state, cwd}:
      root

def Ctx.state(x: T.Ctx) -> T.Path:
  match x:
    case T.Ctx{root, state, cwd}:
      state

def Ctx.cwd(x: T.Ctx) -> T.Path:
  match x:
    case T.Ctx{root, state, cwd}:
      cwd

def ctx.place(m: Maybe<&2, T.Path>) -> T.Path:
  match m:
    case Some{p}:
      p
    case None{}:
      Path.nowhere()

def ctx.cwd(cwds: List<&2, String>, +root: String, +home: String) -> T.Path:
  match cwds:
    case Nil{}:
      Path.nowhere()
    case h <> t:
      ctx.place(Path.norm(root, home, h))

def ctx(c: T.Call) -> T.Ctx:
  match c:
    case T.Call{tool, args, cwds, +root, +home, state, rules}:
      T.Ctx{ctx.place(Path.norm(root, home, root)), ctx.place(Path.norm(root, home, state)), ctx.cwd(cwds, root, home)}

def table(c: T.Call) -> List<&2, T.Project>:
  match c:
    case T.Call{tool, args, cwds, +root, home, state, rules}:
      [T.Project{ctx.place(Path.norm(root, home, root)), rules}]
