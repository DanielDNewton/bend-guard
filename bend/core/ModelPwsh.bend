# bend-guard: what the cmdlets of PowerShell do to files. Names come in lower case,
# aliases are rows of the table cmdlets. A list a,b comes as one word with the
# character Lex.comma between its elements.

import Base
import ./Types.bend as T
import ./Path.bend as Path
import ./Text.bend as Text
import ./Lex.bend as Lex
import ./Model.bend as Model

# ---------------------------------------------------------------------------
# Parameters. Each counts as one character: P a path, D a target, N a new name, X a
# pattern, T the type of a new item, I a file that is sent, F a filter, R -Recurse, W
# -WhatIf, s any other switch, v any other value. PowerShell takes the start of a name for
# the whole name, so the first row that fits counts. -rf goes to an rm of Unix.

def params() -> List<&2, T.Arg>:
  [T.Arg{"-path", "P"}, T.Arg{"-literalpath", "P"}, T.Arg{"-lp", "P"}, T.Arg{"-pspath", "P"}, T.Arg{"-recurse", "R"}, T.Arg{"-force", "s"}, T.Arg{"-filepath", "P"}, T.Arg{"-outfile", "P"}, T.Arg{"-destination", "D"}, T.Arg{"-newname", "N"}, T.Arg{"-name", "N"}, T.Arg{"-pattern", "X"}, T.Arg{"-itemtype", "T"}, T.Arg{"-type", "T"}, T.Arg{"-infile", "I"}, T.Arg{"-confirm", "s"}, T.Arg{"-whatif", "W"}, T.Arg{"-verbose", "s"}, T.Arg{"-debug", "s"}, T.Arg{"-raw", "s"}, T.Arg{"-append", "s"}, T.Arg{"-nonewline", "s"}, T.Arg{"-noclobber", "s"}, T.Arg{"-directory", "s"}, T.Arg{"-file", "s"}, T.Arg{"-hidden", "s"}, T.Arg{"-quiet", "s"}, T.Arg{"-wait", "s"}, T.Arg{"-simplematch", "s"}, T.Arg{"-casesensitive", "s"}, T.Arg{"-passthru", "s"}, T.Arg{"-list", "s"}, T.Arg{"-allmatches", "s"}, T.Arg{"-notmatch", "s"}, T.Arg{"-container", "s"}, T.Arg{"-asbytestream", "s"}, T.Arg{"-notypeinformation", "s"}, T.Arg{"-noemphasis", "s"}, T.Arg{"-usebasicparsing", "s"}, T.Arg{"-usedefaultcredentials", "s"}, T.Arg{"-skipcertificatecheck", "s"}, T.Arg{"-followsymlink", "s"}, T.Arg{"-readonly", "s"}, T.Arg{"-system", "s"}, T.Arg{"-includetypeinformation", "s"}, T.Arg{"-useculture", "s"}, T.Arg{"-relative", "s"}, T.Arg{"-isvalid", "s"}, T.Arg{"-rf", "R"}, T.Arg{"-fr", "R"}, T.Arg{"-filter", "F"}, T.Arg{"-include", "F"}, T.Arg{"-exclude", "F"}]

def param.go(xs: List<&2, T.Arg>, hit: Bool, c: String, +w: String) -> String:
  match xs hit:
    case _ True{}:
      c
    case Nil{} False{}:
      "v"
    case T.Arg{k, d} <> t False{}:
      param.go(t, String.starts_with(k, w), d, w)

def param(+w: String) -> String:
  param.go(params(), False{}, "v", w)

# the switches of cmd: /s, or //s in Git Bash
def slashed(+w: String) -> String:
  Text.pick.s(Text.elem(w, ["/s", "//s", "/S", "//S"]), "-recurse", Text.pick.s(Text.elem(w, ["/q", "//q", "/Q", "//Q", "/f", "//f", "/F", "//F", "/y", "/Y"]), "-force", w))

# the words of a cmdlet. rec: -Recurse. vals: values, each with the character of its
# parameter. pos: the other words. In order.
type Ps is Data:
  Ps{rec: Bool, vals: List<&2, T.Arg>, pos: List<&2, String>}

# want: the character of the parameter that waits for its value, "" for none
type PsSt is Data:
  PsSt{want: String, rec: Bool, vals: List<&2, T.Arg>, pos: List<&2, String>}

def st.param(c: String, has: Bool, v: String, rec: Bool, vals: List<&2, T.Arg>, pos: List<&2, String>) -> PsSt:
  match c has:
    case "R" _:
      PsSt{"", True{}, vals, pos}
    case "s" _:
      PsSt{"", rec, vals, pos}
    case "W" False{}:
      PsSt{"", rec, T.Arg{"W", ""} <> vals, pos}
    case "W" True{}:
      PsSt{"", rec, vals, pos}
    case d True{}:
      PsSt{"", rec, T.Arg{d, v} <> vals, pos}
    case d False{}:
      PsSt{d, rec, vals, pos}

def st.cut(k: Text.Cut, rec: Bool, vals: List<&2, T.Arg>, pos: List<&2, String>) -> PsSt:
  match k:
    case Text.Cut{n, v, has}:
      st.param(param(Text.low(n)), has, v, rec, vals, pos)

def st.k(dash: Bool, free: Bool, w: String, want: String, rec: Bool, vals: List<&2, T.Arg>, pos: List<&2, String>) -> PsSt:
  match dash free:
    case True{} _:
      st.cut(Text.cut(w, 58), rec, vals, pos)
    case False{} False{}:
      PsSt{"", rec, T.Arg{want, w} <> vals, pos}
    case False{} True{}:
      PsSt{"", rec, vals, w <> pos}

def parse.go(ws: List<&2, String>, st: PsSt) -> Ps:
  match ws st:
    case Nil{} PsSt{want, rec, vals, pos}:
      Ps{rec, List.reverse(&2, T.Arg, vals), List.reverse(&2, String, pos)}
    case v <> t PsSt{+want, rec, vals, pos}:
      +w = slashed(v)
      parse.go(t, st.k(String.starts_with(w, "-"), String.is_empty(want), w, want, rec, vals, pos))

def parse(ws: List<&2, String>) -> Ps:
  parse.go(ws, PsSt{"", False{}, [], []})

# the elements of words that can be lists
def elements.go(ws: List<&2, String>, acc: List<&2, String>) -> List<&2, String>:
  match ws:
    case Nil{}:
      List.reverse(&2, String, acc)
    case w <> t:
      elements.go(t, List.reverse.go(&2, String, Lex.elements(w), acc))

def elements(ws: List<&2, String>) -> List<&2, String>:
  elements.go(ws, [])

# ---------------------------------------------------------------------------
# The cmdlets

type Cm is Data:
  Cm.Inert{}
  Cm.Each{k: Model.AKind}   # kind k on each path
  Cm.First{k: Model.AKind}  # the same; without -Path the first word is the path
  Cm.Remove{}
  Cm.Search{}
  Cm.Copy{}
  Cm.Move{}
  Cm.Rename{}
  Cm.New{k: Model.AKind}
  Cm.Net{}
  Cm.Text{}                 # writes the file that its first argument names
  Cm.File{k: Model.AKind}   # its first argument goes to the second one
  Cm.Tree{}                 # deletes a folder when $true stands in its arguments
  Cm.Sync{}                 # copies a folder into another, with /mir or /purge it empties that
  Cm.Other{}

def cmdlets() -> List<&2, Model.Row<Cm>>:
  [Model.Row{["remove-item", "rm", "del", "ri", "rd", "rmdir", "erase"], Cm.Remove{}},
   Model.Row{["get-content", "gc", "cat", "type", "import-csv", "get-filehash", "format-hex"], Cm.Each{Model.AKind.Read{}}},
   Model.Row{["get-childitem", "gci", "ls", "dir", "get-item", "gi", "test-path", "resolve-path", "rvpa"], Cm.Each{Model.AKind.ListDir{}}},
   Model.Row{["set-content", "sc", "add-content", "ac", "clear-content", "clc", "out-file", "tee-object", "tee", "export-csv", "epcsv", "export-clixml"], Cm.First{Model.AKind.Write{}}},
   Model.Row{["[io.file]::writealltext", "[io.file]::writealllines", "[io.file]::writeallbytes", "[io.file]::appendalltext", "[io.file]::appendalllines"], Cm.Text{}},
   Model.Row{["[io.file]::copy"], Cm.File{Model.AKind.Read{}}},
   Model.Row{["[io.file]::move"], Cm.File{Model.AKind.MoveFrom{}}},
   Model.Row{["[io.directory]::delete", ".delete"], Cm.Tree{}},
   Model.Row{["robocopy", "xcopy"], Cm.Sync{}},
   Model.Row{["select-string", "sls"], Cm.Search{}},
   Model.Row{["copy-item", "copy", "cp", "cpi"], Cm.Copy{}},
   Model.Row{["move-item", "move", "mv", "mi"], Cm.Move{}},
   Model.Row{["rename-item", "ren", "rni"], Cm.Rename{}},
   Model.Row{["new-item", "ni"], Cm.New{Model.AKind.Write{}}},
   Model.Row{["mkdir", "md"], Cm.New{Model.AKind.MakeDir{}}},
   Model.Row{["invoke-webrequest", "iwr", "invoke-restmethod", "irm", "curl", "wget"], Cm.Net{}},
   Model.Row{["write-output", "write", "echo", "write-host", "write-error", "write-warning", "get-location", "gl", "pwd", "get-command", "gcm", "get-process", "ps", "gps", "get-date", "get-psdrive", "get-ciminstance", "get-wmiobject", "gwmi", "select-object", "select", "sort-object", "sort", "measure-object", "measure", "group-object", "group", "where-object", "where", "?", "format-table", "ft", "format-list", "fl", "out-string", "out-null", "out-host", "compare-object", "diff", "convertto-json", "convertfrom-json", "get-member", "gm", "get-help", "get-history", "get-service", "start-sleep", "sleep", "split-path", "join-path", "get-random", "get-host", "get-variable", "clear-host", "cls", "foreach-object", "foreach", "%", "if", "else", "elseif", "while", "do", "try", "catch", "finally", "return", "in"], Cm.Inert{}}]

# what Remove-Item gets: its own paths, or those that come through the | when it has none
def fed(own: List<&2, String>, items: List<&2, String>) -> List<&2, String>:
  match own:
    case Nil{}:
      Model.or_hole(items)
    case x <> t:
      x <> t

def shares(xs: List<&2, String>, +ys: List<&2, String>) -> Bool:
  match xs:
    case Nil{}:
      False{}
    case x <> t:
      Text.elem(x, ys)

# own: $_ is one of the items here
def remove(own: List<&2, String>, rec: Bool, f: Model.Feed, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match f:
    case Model.Feed{text, +items, whole, made}:
      +all = fed(own, items)
      Model.paths(all, Model.kind(rec || (whole && shares(all, items)), Model.AKind.DeleteTree{}, Model.AKind.Delete{}), cwds, home)

def tree(xs: List<&2, String>, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match xs:
    case Con{+x, t}:
      Model.pick(Text.elem("$true", x <> t), Model.path(Model.AKind.DeleteTree{}, cwds, home, Text.pick.s(String.eq(x, "$true"), SCon{Path.hole(), ""}, x)), Model.unknown("what it deletes is not known"))
    case Nil{}:
      Model.unknown("what it deletes is not known")

def low_any(ws: List<&2, String>, +xs: List<&2, String>) -> Bool:
  match ws:
    case Nil{}:
      False{}
    case w <> t:
      Text.elem(Text.low(w), xs) || low_any(t, xs)

def sync(+all: List<&2, String>, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match all:
    case Con{x, Con{to, t}}:
      Model.join(Model.path(Model.AKind.ReadTree{}, cwds, home, x), Model.path(Model.kind(low_any(t, ["/mir", "/purge"]), Model.AKind.DeleteTree{}, Model.AKind.WriteTree{}), cwds, home, to))
    case _:
      Model.nothing()

# a listing of all files below a folder
def lists_all(o: Ps) -> Bool:
  match o:
    case Ps{rec, +vals, pos}:
      rec && List.is_empty(&2, String, Model.vals(vals, "FTI")) && Bool.not(Text.has_any(Text.spaced(List.append(&2, String, Model.vals(vals, "P"), pos)), "*?"))

# without a path, the paths come from the command before the |
def piped(xs: List<&2, String>) -> T.Meaning:
  match xs:
    case Nil{}:
      Model.unknown("its paths come from another command")
    case _:
      Model.nothing()

# the target paths: those with a name, or else the first word
def or_first(xs: List<&2, String>, pos: List<&2, String>) -> List<&2, String>:
  match xs pos:
    case x <> t _:
      x <> t
    case Nil{} p <> t:
      [p]
    case Nil{} Nil{}:
      []

# the paths under each folder of xs with the name n
def under(xs: List<&2, String>, +n: String) -> List<&2, String>:
  match xs:
    case Nil{}:
      []
    case x <> t:
      (x ++ "/" ++ n) <> under(t, n)

def new.paths(xs: List<&2, String>, ns: List<&2, String>) -> List<&2, String>:
  match xs ns:
    case x <> t n <> r:
      under(x <> t, n)
    case Nil{} ns2:
      ns2
    case xs2 Nil{}:
      xs2

# -ItemType Directory, or its start
def new.kind(ts: List<&2, String>, k: Model.AKind) -> Model.AKind:
  match ts:
    case Nil{}:
      k
    case t <> r:
      Model.kind(String.starts_with(Text.low(t), "d"), Model.AKind.MakeDir{}, Model.AKind.Write{})

# one path and its new name, which stands in the same folder
def rename(xs: List<&2, String>, ns: List<&2, String>, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match xs ns:
    case +x <> t n <> r:
      Model.join(Model.path(Model.AKind.MoveFrom{}, cwds, home, x), Model.path(Model.AKind.WriteTree{}, cwds, home, x ++ "/../" ++ n))
    case xs2 _:
      Model.paths(xs2, Model.AKind.MoveFrom{}, cwds, home)

# the pattern is a word of its own unless -Pattern gives it
def search(given: List<&2, String>, pos: List<&2, String>) -> List<&2, String>:
  match given pos:
    case Nil{} p <> t:
      t
    case _ xs:
      xs

# the words that are left when the first one is a path, unless -Path gives it
def after_path(xs: List<&2, String>, pos: List<&2, String>) -> List<&2, String>:
  match xs:
    case Nil{}:
      Text.drop(pos, 1n)
    case _:
      pos

# named: the values of the path parameters. all: these and the other words
def run.k(c: Cm, name: String, +rec: Bool, +vs: List<&2, T.Arg>, +named: List<&2, String>, +pos: List<&2, String>, +all: List<&2, String>, f: Model.Feed, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match c:
    case Cm.Inert{}:
      Model.inert()
    case Cm.Each{k}:
      Model.paths(all, k, cwds, home)
    case Cm.First{k}:
      Model.paths(elements(or_first(named, pos)), k, cwds, home)
    case Cm.Remove{}:
      remove(all, rec, f, cwds, home)
    case Cm.Search{}:
      Model.paths(elements(List.append(&2, String, named, search(Model.vals(vs, "X"), pos))), Model.AKind.Read{}, cwds, home)
    case Cm.Copy{}:
      Model.join(piped(all), Model.move(List.append(&2, String, all, Model.vals(vs, "D")), Model.kind(rec, Model.AKind.ReadTree{}, Model.AKind.Read{}), cwds, home))
    case Cm.Move{}:
      Model.join(piped(all), Model.move(List.append(&2, String, all, Model.vals(vs, "D")), Model.AKind.MoveFrom{}, cwds, home))
    case Cm.Rename{}:
      Model.join(piped(all), rename(or_first(named, pos), List.append(&2, String, Model.vals(vs, "N"), after_path(named, pos)), cwds, home))
    case Cm.New{k}:
      Model.paths(new.paths(all, Model.vals(vs, "N")), new.kind(Model.vals(vs, "T"), k), cwds, home)
    case Cm.Net{}:
      Model.join(Model.inert(), Model.join(Model.paths(named, Model.AKind.Write{}, cwds, home), Model.paths(Model.vals(vs, "I"), Model.AKind.Read{}, cwds, home)))
    case Cm.Text{}:
      Model.paths(List.take(&2, String, all, 1n), Model.AKind.Write{}, cwds, home)
    case Cm.File{k}:
      Model.move(List.take(&2, String, all, 2n), k, cwds, home)
    case Cm.Tree{}:
      tree(all, cwds, home)
    case Cm.Sync{}:
      sync(all, cwds, home)
    case Cm.Other{}:
      Model.unknown("the command " ++ name ++ " is not known")

def paths_of(o: Ps) -> List<&2, String>:
  match o:
    case Ps{rec, vs, pos}:
      List.append(&2, String, Model.vals(vs, "P"), pos)

def letters(s: String, ok: Bool) -> Bool:
  match s:
    case SNil{}:
      ok
    case SCon{c, t}:
      letters(t, ok && Text.is_letter(c))

def off_disk.k(c: Text.Cut) -> Bool:
  match c:
    case Text.Cut{+d, t, has}:
      has && Nat.is_lt(1n, String.length(d)) && letters(d, True{}) && Bool.not(Text.head_is(t, 47))

# the first path is in a drive that holds no files: HKCU:\x, Cert:\x, Registry::x. It is no
# address such as https://x.
def off_disk(ws: List<&2, String>) -> Bool:
  match ws:
    case Nil{}:
      False{}
    case w <> t:
      off_disk.k(Text.cut(w, 58))

def run(c: Cm, name: String, +o: Ps, f: Model.Feed, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Ps{rec, +vs, pos}:
      Model.pick(List.is_empty(&2, String, Model.vals(vs, "W")) && Bool.not(off_disk(paths_of(o))), run.k(c, name, rec, vs, Model.vals(vs, "P"), pos, elements(paths_of(o)), f, cwds, home), Model.inert())

# [System.IO.File] is [IO.File]
def cmdlet(+name: String) -> Cm:
  Model.find(Cm, cmdlets(), Text.pick.s(String.starts_with(name, "[system."), "[" ++ String.drop(name, 8n), name), Cm.Other{})
