# bend-guard: what a call of one of Claude's tools does, read from its arguments.
# A tool that is not in the table is not understood.

import Base
import ./Types.bend as T
import ./Model.bend as Model
import ./ModelShell.bend as ModelShell

# ---------------------------------------------------------------------------
# Arguments. A list comes as its key once for each entry, and a list of objects as
# <key>.<field> for each field of each entry (hooks/call.ts).

def vals.if(hit: Bool, v: String, rest: List<&2, String>) -> List<&2, String>:
  match hit:
    case True{}:
      v <> rest
    case False{}:
      rest

# every value given under key, in order
def vals(args: List<&2, T.Arg>, +key: String) -> List<&2, String>:
  match args:
    case Nil{}:
      []
    case T.Arg{k, v} <> t:
      vals.if(String.eq(k, key), v, vals(t, key))

# kind k on each path given under key
def at(+args: List<&2, T.Arg>, key: String, +k: Model.AKind, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  Model.paths(vals(args, key), k, cwds, home)

# Artifact and ArtifactData send local files away (file_path, file_paths, root, and the
# file_path of each entry of writes) and save others in out_dir.
def artifact(+args: List<&2, T.Arg>, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  Model.join_all([at(args, "file_path", Model.AKind.Read{}, cwds, home), at(args, "file_paths", Model.AKind.Read{}, cwds, home), at(args, "writes.file_path", Model.AKind.Read{}, cwds, home), at(args, "root", Model.AKind.ReadTree{}, cwds, home), at(args, "out_dir", Model.AKind.WriteTree{}, cwds, home)])

# ---------------------------------------------------------------------------
# The tools

type Tool is Data:
  Tool.Read{key: String}
  Tool.Write{key: String}
  Tool.Grep{}
  Tool.Glob{}
  Tool.Shell{sh: T.Shell}
  Tool.Artifact{}
  Tool.Inert{}              # touches no file of the project itself
  Tool.Other{}

def tools() -> List<&2, Model.Row<Tool>>:
  [Model.Row{["Bash", "Monitor"], Tool.Shell{T.Bash{}}},
   Model.Row{["PowerShell"], Tool.Shell{T.Pwsh{}}},
   Model.Row{["Read"], Tool.Read{"file_path"}},
   Model.Row{["Edit", "Write", "MultiEdit"], Tool.Write{"file_path"}},
   Model.Row{["NotebookEdit"], Tool.Write{"notebook_path"}},
   Model.Row{["Grep"], Tool.Grep{}},
   Model.Row{["Glob"], Tool.Glob{}},
   Model.Row{["LSP"], Tool.Read{"filePath"}},
   Model.Row{["Artifact", "ArtifactData"], Tool.Artifact{}},
   Model.Row{["Agent", "Workflow", "Skill", "ToolSearch", "TodoWrite", "WebSearch", "WebFetch", "AskUserQuestion", "ListAgents", "SendMessage", "TaskStop", "StructuredOutput", "SubagentHandback", "ReportFindings", "TaskCreate", "TaskUpdate", "TaskList", "TaskGet", "TaskOutput", "GetTask", "BashOutput", "KillShell", "PushNotification", "EnterPlanMode", "ExitPlanMode", "CronCreate", "CronList", "CronDelete", "RemoteTrigger", "ArtifactComments"], Tool.Inert{}}]

def kind(+name: String) -> Tool:
  Model.find(Tool, tools(), name, Tool.Other{})

def shell(texts: List<&2, String>, sh: T.Shell, sure: Bool, cwds: List<&2, String>, root: String, home: String) -> T.Meaning:
  match texts:
    case Nil{}:
      Model.nothing()
    case text <> t:
      ModelShell.shell(sh, sure, cwds, root, home, text)

def tool.k(k: Tool, sure: Bool, name: String, +args: List<&2, T.Arg>, +cwds: List<&2, String>, root: String, +home: String) -> T.Meaning:
  match k:
    case Tool.Read{key}:
      at(args, key, Model.AKind.Read{}, cwds, home)
    case Tool.Write{key}:
      at(args, key, Model.AKind.Write{}, cwds, home)
    case Tool.Grep{}:
      Model.paths_or_here(vals(args, "path"), Model.AKind.ReadTree{}, cwds, home)
    case Tool.Glob{}:
      Model.paths_or_here(vals(args, "path"), Model.AKind.ListDir{}, cwds, home)
    case Tool.Shell{sh}:
      shell(vals(args, "command"), sh, sure, cwds, root, home)
    case Tool.Artifact{}:
      artifact(args, cwds, home)
    case Tool.Inert{}:
      Model.inert()
    case Tool.Other{}:
      Model.unknown("the tool " ++ name ++ " is not known")

# what the call does; each path is read from every folder that the shell can be in. sure: from
# those where it can be if no cd fails
def tool(sure: Bool, c: T.Call) -> T.Meaning:
  match c:
    case T.Call{+name, args, cwds, root, home, state, rules}:
      tool.k(kind(name), sure, name, args, ModelShell.known(cwds), root, home)
