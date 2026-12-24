# bend-guard: what the programs do that work on files, under bash and under
# PowerShell. Most of them are rows of the table programs.

import Base
import ./Types.bend as T
import ./Text.bend as Text
import ./Deletes.bend as Deletes
import ./Words.bend as Words
import ./Model.bend as Model

# ---------------------------------------------------------------------------
# What a program can be. val and long: its flags with a value (Model.parse).

type Prog is Data:
  Prog.Inert{}
  # reads its operands, after the first ones, n of them (a pattern, a script). given:
  # flags that stand for these; the value of -f is a file then. tree: flags that make
  # it read whole folders, and the folder of the shell when none is named.
  Prog.Reads{n: Nat, given: String, tree: String, val: String, long: List<&2, T.Arg>}
  Prog.Sort{}
  Prog.Lists{val: String}
  Prog.Fd{}
  # kind k on every operand
  Prog.Each{k: Model.AKind, val: String, long: List<&2, T.Arg>}
  Prog.Rm{}
  Prog.Cp{val: String}
  Prog.Mv{}
  Prog.Ln{}
  Prog.Sed{}
  Prog.Yq{}
  Prog.Jq{}
  Prog.Awk{}
  Prog.Dd{}
  Prog.Patch{}
  Prog.Perl{}
  Prog.Find{}
  # out: the flags with a file that it writes; in: those with a file that it reads
  Prog.Net{out: String, in: String, val: String}
  Prog.Npm{}
  Prog.Runs{}               # runs code that is not read here
  Prog.Code{}               # the same, but the code can stand in the command
  Prog.Away{}               # what it does, it does on another computer or in a container
  Prog.Torn{}               # Words.torn
  Prog.Other{}

def ctx_longs() -> List<&2, T.Arg>:
  T.Arg{"--regexp=", "e"} <> T.Arg{"--file=", "f"} <> Model.valued(["--context", "--after-context", "--before-context", "--max-count"], "C")

def grep_longs() -> List<&2, T.Arg>:
  T.Arg{"--recursive", "r"} <> T.Arg{"--dereference-recursive", "R"} <> T.Arg{"--files-with-matches", "l"} <> T.Arg{"--exclude-from=", "f"} <> T.Arg{"--color", "I"} <> List.append(&2, T.Arg, Model.valued(["--include", "--exclude", "--exclude-dir", "--label", "--color", "--binary-files", "--devices", "--directories"], "I"), ctx_longs())

def rg_longs() -> List<&2, T.Arg>:
  T.Arg{"--files", "0"} <> List.append(&2, T.Arg, Model.valued(["--glob", "--iglob", "--type", "--type-not", "--max-depth", "--max-columns", "--sort", "--sortr", "--replace", "--threads", "--color", "--encoding", "--max-filesize", "--engine", "--type-add", "--type-clear", "--pre", "--pre-glob", "--ignore-file"], "g"), ctx_longs())

# programs that work on another computer, in a container or in a store
def away() -> List<&2, String>:
  ["ssh", "docker", "docker-compose", "podman", "nerdctl", "kubectl", "oc", "helm", "aws", "gsutil", "gcloud", "az", "s3cmd", "mc", "rclone", "hdfs", "hadoop", "adb", "multipass", "fly", "flyctl", "awslocal", "supabase", "databricks", "modal", "heroku", "minikube", "vagrant", "lxc", "limactl", "ddev", "buildah"]

# python stands for python3.12 too (prog)
def languages() -> List<&2, String>:
  ["node", "tsx", "python", "py", "ruby", "php"]

def programs() -> List<&2, Model.Row<Prog>>:
  [Model.Row{["cat", "tac", "less", "more", "md5sum", "sha1sum", "sha256sum", "sha512sum", "cksum", "wc", "comm", "rev"], Prog.Reads{0n, "", "", "", []}},
   Model.Row{["base64", "fold"], Prog.Reads{0n, "", "", "w", Model.valued(["--wrap", "--width"], "w")}},
   Model.Row{["fmt"], Prog.Reads{0n, "", "", "wpg", Model.valued(["--width", "--prefix", "--goal"], "w")}},
   Model.Row{["paste"], Prog.Reads{0n, "", "", "d", Model.valued(["--delimiters"], "d")}},
   Model.Row{["expand", "unexpand"], Prog.Reads{0n, "", "", "t", Model.valued(["--tabs"], "t")}},
   Model.Row{["nl"], Prog.Reads{0n, "", "", "bdfhilnsvw", []}},
   Model.Row{["bat"], Prog.Reads{0n, "", "", "lrHm", Model.valued(["--language", "--line-range", "--highlight-line", "--style", "--theme", "--color", "--paging"], "l")}},
   Model.Row{["strings"], Prog.Reads{0n, "", "", "net", Model.valued(["--bytes", "--radix", "--encoding"], "n")}},
   Model.Row{["file"], Prog.Reads{0n, "", "", "eFmP", []}},
   Model.Row{["cmp"], Prog.Reads{0n, "", "", "in", Model.valued(["--ignore-initial", "--bytes"], "n")}},
   Model.Row{["head", "tail"], Prog.Reads{0n, "", "", "ncs", Model.valued(["--lines", "--bytes", "--sleep-interval", "--pid"], "n")}},
   Model.Row{["sort"], Prog.Sort{}},
   Model.Row{["uniq"], Prog.Reads{0n, "", "", "fsw", Model.valued(["--skip-fields", "--skip-chars", "--check-chars"], "f")}},
   Model.Row{["cut"], Prog.Reads{0n, "", "", "cfdb", Model.valued(["--output-delimiter", "--delimiter", "--fields", "--characters", "--bytes"], "d")}},
   Model.Row{["od"], Prog.Reads{0n, "", "", "AjNSt", []}},
   Model.Row{["xxd"], Prog.Reads{0n, "", "", "clogsn", []}},
   Model.Row{["hexdump"], Prog.Reads{0n, "", "", "nsef", []}},
   Model.Row{["column"], Prog.Reads{0n, "", "", "csoNREHOWTnCl", Model.valued(["--output-width", "--separator", "--output-separator", "--table-columns", "--table-right", "--table-name", "--table-hide", "--table-order", "--table-wrap", "--table-truncate"], "s")}},
   Model.Row{["diff"], Prog.Reads{0n, "", "*", "UCxIWFL", T.Arg{"--color", "x"} <> Model.valued(["--unified", "--context", "--exclude", "--exclude-from", "--color", "--label", "--width", "--ignore-matching-lines"], "x")}},
   Model.Row{["jq"], Prog.Jq{}},
   Model.Row{["awk", "gawk", "mawk"], Prog.Awk{}},
   Model.Row{["grep", "egrep", "fgrep"], Prog.Reads{1n, "ef", "rR", "eABCmfdD", grep_longs()}},
   Model.Row{["rg"], Prog.Reads{1n, "ef0", "*", "eABCmfgtTdMjEr", rg_longs()}},
   Model.Row{["ls", "dir", "tree", "du", "stat"], Prog.Lists{"IwTLPc"}},
   Model.Row{["find"], Prog.Find{}},
   Model.Row{["fd", "fdfind"], Prog.Fd{}},
   Model.Row{["touch", "truncate"], Prog.Each{Model.AKind.Write{}, "tdrs", [T.Arg{"--date=", "d"}, T.Arg{"--reference=", "r"}, T.Arg{"--size=", "s"}]}},
   Model.Row{["tee", "shred", "sponge"], Prog.Each{Model.AKind.Write{}, "ns", []}},
   Model.Row{["mkdir"], Prog.Each{Model.AKind.MakeDir{}, "m", [T.Arg{"--mode=", "m"}]}},
   Model.Row{["rmdir", "unlink"], Prog.Each{Model.AKind.Delete{}, "", []}},
   Model.Row{["rimraf", "del-cli", "trash", "trash-put"], Prog.Each{Model.AKind.DeleteTree{}, "", []}},
   Model.Row{["rm"], Prog.Rm{}},
   Model.Row{["cp", "install"], Prog.Cp{"tSmog"}},
   Model.Row{["rsync"], Prog.Cp{"efBMT"}},
   Model.Row{["scp"], Prog.Cp{"cFiJloPS"}},
   Model.Row{["mv"], Prog.Mv{}},
   Model.Row{["ln"], Prog.Ln{}},
   Model.Row{["sed", "gsed"], Prog.Sed{}},
   Model.Row{["yq"], Prog.Yq{}},
   Model.Row{["dd"], Prog.Dd{}},
   Model.Row{["patch"], Prog.Patch{}},
   Model.Row{["perl"], Prog.Perl{}},
   Model.Row{["curl"], Prog.Net{"oDc", "TKi", "oTdFKHXuAebcmwxDErCUz"}},
   Model.Row{["wget"], Prog.Net{"OoaP", "i", "OoaPUTteiQADRXIwlB"}},
   Model.Row{["npm", "pnpm", "yarn", "bun"], Prog.Npm{}},
   Model.Row{["bash", "sh", "zsh", "dash", "ksh", "su", "script", "eval", "iex", "invoke-expression", "pwsh", "powershell", "cmd", "java", "go", "cargo", "make"], Prog.Runs{}},
   Model.Row{languages(), Prog.Code{}},
   Model.Row{away(), Prog.Away{}},
   Model.Row{[Words.torn()], Prog.Torn{}},
   Model.Row{["echo", "printf", "envsubst", "trap", "xargs", "pwd", "true", "false", ":", "test", "[", "date", "sleep", "wait", "exit", "return", "which", "type", "where", "whoami", "hostname", "uname", "id", "groups", "ps", "pgrep", "tasklist", "netstat", "ss", "lsof", "df", "free", "uptime", "nproc", "printenv", "export", "unset", "set", "shopt", "seq", "tr", "yes", "expr", "basename", "dirname", "realpath", "readlink", "clear", "gh", "[[", "for", "fi", "done", "}"], Prog.Inert{}}]

# ---------------------------------------------------------------------------

def reads.k(whole: Bool, ops: List<&2, String>, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match whole:
    case True{}:
      Model.paths_or_here(ops, Model.AKind.ReadTree{}, cwds, home)
    case False{}:
      Model.paths(ops, Model.AKind.Read{}, cwds, home)

def sort(+o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, ops}:
      Model.join(Model.paths(ops, Model.AKind.Read{}, cwds, home), Model.paths(Model.vals(vs, "o"), Model.AKind.Write{}, cwds, home))

def file_vals(b: Bool, vs: List<&2, T.Arg>) -> List<&2, String>:
  match b:
    case True{}:
      Model.vals(vs, "f")
    case False{}:
      []

# tree "*": always. grep -l also tells the names of the files.
def reads(o: Model.Opts, n: Nat, +given: String, +tree: String, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{+fl, vs, ops}:
      +files = Text.drop(ops, Text.pick.n(Text.has_any(fl, given), 0n, n))
      Model.join(reads.k(String.eq(tree, "*") || Text.has_any(fl, tree), files, cwds, home), Model.join(Model.paths(file_vals(Text.has_char(given, 'f'), vs), Model.AKind.Read{}, cwds, home),
        Model.paths(Text.pick.l(Text.has_char(given, 'e') && Text.has_char(fl, 'l'), files, []), Model.AKind.ListDir{}, cwds, home)))

# n: how many words come before the folders
def lists(o: Model.Opts, n: Nat, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, ops}:
      Model.paths_or_here(Text.drop(ops, n), Model.AKind.ListDir{}, cwds, home)

def each(o: Model.Opts, +k: Model.AKind, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, ops}:
      Model.paths(ops, k, cwds, home)

def rm(o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, ops}:
      Model.paths(ops, Model.kind(Text.has_any(fl, "rR"), Model.AKind.DeleteTree{}, Model.AKind.Delete{}), cwds, home)

# the operands go to the last of them, or to the folder that -t gives
def moves(to: List<&2, String>, ops: List<&2, String>, k: Model.AKind, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match to:
    case Nil{}:
      Model.move(ops, k, cwds, home)
    case d <> t:
      Model.move(List.append(&2, String, ops, [d]), k, cwds, home)

# the long flags of cp, mv, ln, install and rsync; an x does not count
def copy_longs() -> List<&2, T.Arg>:
  T.Arg{"--target-directory=", "t"} <> T.Arg{"--recursive", "r"} <> T.Arg{"--archive", "a"} <> Model.valued(["--suffix", "--mode", "--owner", "--group", "--exclude", "--include", "--exclude-from", "--include-from", "--files-from", "--filter", "--rsh", "--rsync-path", "--chmod", "--chown", "--log-file", "--backup-dir", "--partial-dir", "--temp-dir", "--compare-dest", "--copy-dest", "--link-dest", "--password-file", "--bwlimit", "--max-size", "--min-size", "--timeout", "--port", "--out-format", "--info"], "x")

def cp(o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, ops}:
      moves(Model.vals(vs, "t"), ops, Model.kind(Text.has_any(fl, "rRa"), Model.AKind.ReadTree{}, Model.AKind.Read{}), cwds, home)

def mv(o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, ops}:
      moves(Model.vals(vs, "t"), ops, Model.AKind.MoveFrom{}, cwds, home)

# ln target... link: the link is made, and shows what stands in the target
def ln.rev(rev: List<&2, String>, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match rev:
    case Nil{}:
      Model.nothing()
    case Con{+x, Nil{}}:
      Model.move([x, "."], Model.AKind.Read{}, cwds, home)
    case Con{dst, srcs}:
      Model.move.rev(dst <> srcs, Model.AKind.Read{}, cwds, home)

def ln(o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, ops}:
      ln.rev(List.reverse(&2, String, ops), cwds, home)

# -i writes the files, else they are read. macOS has an empty word after -i.
def some(xs: List<&2, String>) -> List<&2, String>:
  match xs:
    case Nil{}:
      []
    case +x <> t:
      Model.vals.k(Bool.not(String.is_empty(x)), x, some(t))

def in_place() -> List<&2, T.Arg>:
  [T.Arg{"--in-place", "i"}, T.Arg{"--inplace", "i"}, T.Arg{"--in-place=", "i"}, T.Arg{"--expression=", "e"}, T.Arg{"--file=", "f"}]

def sed(o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{+fl, vs, ops}:
      Model.paths(Text.drop(some(ops), Text.pick.n(Text.has_any(fl, "ef"), 0n, 1n)), Model.kind(Text.has_any(fl, "i"), Model.AKind.Write{}, Model.AKind.Read{}), cwds, home)

# yq e and its like: the expression comes after it
def yq(args: List<&2, String>) -> List<&2, String>:
  match args:
    case Nil{}:
      []
    case +w <> +t:
      Text.pick.l(Text.elem(w, ["e", "eval", "ea", "eval-all"]), t, w <> t)

# --arg n v gives a value, --slurpfile n f a file, which goes to the end. st: 0 at a word, 2
# and 1 before n and v, 4 and 3 before n and f.
def jq.next(st: Nat, +w: String) -> Nat:
  match st:
    case 0n:
      Text.pick.n(Text.elem(w, ["--arg", "--argjson"]), 2n, Text.pick.n(Text.elem(w, ["--slurpfile", "--rawfile"]), 4n, 0n))
    case 3n:
      0n
    case 1n+n:
      n

def jq(args: List<&2, String>, +st: Nat, +acc: List<&2, String>, +files: List<&2, String>) -> List<&2, String>:
  match args:
    case Nil{}:
      List.reverse(&2, String, List.append(&2, String, files, acc))
    case +w <> t:
      +n = jq.next(st, w)
      jq(t, n, Text.pick.l(Nat.is_eq(st, 0n) && Nat.is_eq(n, 0n), w <> acc, acc), Text.pick.l(Nat.is_eq(st, 3n), w <> files, files))

# -i inplace writes the files
def awk(o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{fl, +vs, ops}:
      Model.join(Model.paths(Text.drop(ops, Text.pick.n(Text.has_char(fl, 'f'), 0n, 1n)), Model.kind(Text.elem("inplace", Model.vals(vs, "i")), Model.AKind.Write{}, Model.AKind.Read{}), cwds, home), Model.paths(Model.vals(vs, "f"), Model.AKind.Read{}, cwds, home))

def dd(args: List<&2, String>, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match args:
    case Nil{}:
      Model.nothing()
    case +w <> t:
      Model.join(Model.pick(String.starts_with(w, "if="), Model.path(Model.AKind.Read{}, cwds, home, String.drop(w, 3n)), Model.pick(String.starts_with(w, "of="), Model.path(Model.AKind.Write{}, cwds, home, String.drop(w, 3n)), Model.nothing())), dd(t, cwds, home))

# patch file [patchfile]; without a file the patch names them
def patch(o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, Nil{}}:
      Model.unknown("the patch names the files")
    case Model.Opts{fl, vs, Con{x, t}}:
      Model.join(Model.path(Model.AKind.Write{}, cwds, home, x), Model.paths(t, Model.AKind.Read{}, cwds, home))

# ---------------------------------------------------------------------------
# Code of another language in a command: after -c, -e, -r and their like, or, when no
# script is named, in what the program reads from its input.

def is_code_flag(+w: String) -> Bool:
  Text.elem(w, ["--eval", "--print"]) || (String.starts_with(w, "-") && Bool.not(String.starts_with(w, "--")) && Nat.is_lt(String.length(w), 6n) && Text.has_any(String.take(String.reverse(w), 1n), "cerpE"))

# take: the next word is code. script: a script is named. text: the input
def code(args: List<&2, String>, +take: Bool, +acc: String, +script: Bool, text: String) -> String:
  match args:
    case Nil{}:
      Text.pick.s(script || Bool.not(String.is_empty(acc)), acc, text)
    case +w <> t:
      code(t, Bool.not(take) && is_code_flag(w), Text.pick.s(take, acc ++ w ++ "\n", acc), script || Bool.not(take || String.starts_with(w, "-")), text)

def hidden(b: Bool) -> List<&2, T.Action>:
  match b:
    case True{}:
      [T.HiddenDelete{}]
    case False{}:
      []

# code that is not read, but searched for a recursive delete. shell: it is a text for a shell
def searched(shell: Bool, text: String) -> T.Meaning:
  T.Unknown{"it runs code that is not read", hidden(Deletes.recursive_delete(shell, text))}

# perl runs its script; with -i it writes the files too
def perl(o: Model.Opts, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{+fl, vs, ops}:
      Model.pick(Text.has_any(fl, "i"), Model.paths(Text.drop(ops, Text.pick.n(Text.has_any(fl, "eE"), 0n, 1n)), Model.AKind.Write{}, cwds, home), Model.nothing())

# ---------------------------------------------------------------------------
# find: the folders before the first test. -delete deletes them with everything in them,
# or something in them when a test chooses, and -exec and its like run a command.

def find.starts(ws: List<&2, String>, done: Bool, +acc: List<&2, String>) -> List<&2, String>:
  match ws done:
    case _ True{}:
      acc
    case Nil{} False{}:
      acc
    case +w <> t False{}:
      +link = Text.elem(w, ["-H", "-L", "-P"])
      +test = Bool.not(link) && (String.starts_with(w, "-") || String.starts_with(w, "(") || String.starts_with(w, "!"))
      find.starts(t, test, Text.pick.l(link || test, acc, w <> acc))

# w after the word was leaves files out. -type f and -name '*' do not.
def find.picks(+was: String, +w: String) -> Bool:
  (String.eq(was, "-type") && Bool.not(String.eq(w, "f"))) || (Text.elem(was, ["-name", "-iname"]) && Bool.not(String.eq(w, "*"))) || (String.starts_with(w, "-") && Bool.not(Text.elem(w, ["-H", "-L", "-P", "-delete", "-depth", "-d", "-mindepth", "-xdev", "-mount", "-print", "-print0", "-ls", "-true", "-a", "-and", "-not", "-type", "-name", "-iname"])))

def is_exec(w: String) -> Bool:
  Text.elem(w, ["-exec", "-execdir", "-ok", "-okdir"])

# Some test chooses among the files. no: a -not or a ! came before; what it leaves out are few.
def find.chooses(ws: List<&2, String>, stop: Bool, +was: String, +no: Bool, acc: Bool) -> Bool:
  match ws stop:
    case _ True{}:
      acc
    case Nil{} False{}:
      acc
    case +w <> t False{}:
      +end = is_exec(w)
      find.chooses(t, end, w, Text.elem(w, ["-not", "!"]) || (no && Text.elem(was, ["-not", "!"])), acc || (Bool.not(no || end) && find.picks(was, w)))

def find.all(ws: List<&2, String>) -> Bool:
  Bool.not(find.chooses(ws, False{}, "", False{}, False{}))

# w with v for each key, a text of n+1 characters. skip: characters of a key that was met
def subst(w: String, skip: Nat, +key: String, +n: Nat, +v: String, +acc: String) -> String:
  match w skip:
    case SNil{} _:
      String.reverse(acc)
    case SCon{c, t} 1n+k:
      subst(t, k, key, n, v, acc)
    case SCon{+c, +t} 0n:
      +hit = String.starts_with(SCon{c, t}, key)
      subst(t, Text.pick.n(hit, n, 0n), key, n, v, String.reverse.go(Text.pick.s(hit, v, SCon{c, ""}), acc))

def subst.ws(ws: List<&2, String>, +key: String, +n: Nat, +v: String, acc: List<&2, String>) -> List<&2, String>:
  match ws:
    case Nil{}:
      List.reverse(&2, String, acc)
    case w <> t:
      subst.ws(t, key, n, v, subst(w, 0n, key, n, v, "") <> acc)

# argv once for each path
def run_on.each(items: List<&2, String>, +argv: List<&2, String>, +key: String, +n: Nat) -> List<&2, List<&2, String>>:
  match items:
    case Nil{}:
      []
    case i <> t:
      subst.ws(argv, key, n, i, []) <> run_on.each(t, argv, key, n)

def is_rm(argv: List<&2, String>) -> Bool:
  match argv:
    case Nil{}:
      False{}
    case n <> t:
      String.eq(n, "rm")

def run_on.k(all: Bool, argv: List<&2, String>) -> List<&2, String>:
  match all argv:
    case True{} n <> t:
      n <> "-r" <> t
    case _ ws:
      ws

def run_on.how(none: Bool, argv: List<&2, String>, items: List<&2, String>, +key: String) -> List<&2, List<&2, String>>:
  match none:
    case True{}:
      [List.reverse.go(&2, String, List.reverse(&2, String, argv), items)]
    case False{}:
      run_on.each(items, argv, key, Nat.sub(String.length(key), 1n))

# argv with each of the paths items for key, or with all of them behind it when key is "".
# whole: these are all files below a folder, and rm takes them all.
def run_on(+argv: List<&2, String>, items: List<&2, String>, whole: Bool, +key: String) -> List<&2, List<&2, String>>:
  run_on.how(String.is_empty(key), run_on.k(whole && is_rm(argv), argv), Model.or_hole(items), key)

def exec.first(b: Bool) -> Maybe<&2, List<&2, String>>:
  match b:
    case True{}:
      Some{[]}
    case False{}:
      None{}

def exec.next(end: Bool, w: String, rev: List<&2, String>) -> Maybe<&2, List<&2, String>>:
  match end:
    case True{}:
      None{}
    case False{}:
      Some{w <> rev}

def exec.end(end: Bool, rev: List<&2, String>, items: List<&2, String>, whole: Bool, rest: List<&2, List<&2, String>>) -> List<&2, List<&2, String>>:
  match end:
    case True{}:
      List.append(&2, List<&2, String>, run_on(List.reverse(&2, String, rev), items, whole, "{}"), rest)
    case False{}:
      rest

# The commands of -exec and its like, each with a ; or a + at its end. in: the words of one
# so far, reversed.
def find.runs(ws: List<&2, String>, in: Maybe<&2, List<&2, String>>, +items: List<&2, String>, +whole: Bool) -> List<&2, List<&2, String>>:
  match ws in:
    case Nil{} _:
      []
    case w <> t None{}:
      find.runs(t, exec.first(is_exec(w)), items, whole)
    case +w <> t Some{+rev}:
      +end = Text.elem(w, [";", "+"])
      exec.end(end, rev, items, whole, find.runs(t, exec.next(end, w, rev), items, whole))

def find.delete(all: Bool, dirs: List<&2, String>, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match all:
    case False{}:
      Model.paths(Model.inside(dirs), Model.AKind.Delete{}, cwds, home)
    case True{}:
      Model.paths(dirs, Model.AKind.DeleteTree{}, cwds, home)

# what find runs, and on what
def find.commands(+ws: List<&2, String>) -> List<&2, List<&2, String>>:
  find.runs(ws, None{}, Model.inside(Model.or_dot(find.starts(ws, False{}, []))), find.all(ws))

# fd looks for its first word in the folders that follow
def fd.opts(args: List<&2, String>) -> Model.Opts:
  Model.parse("tedEcjSoxX", [], args)

# the same for fd. ws: the command after its -x
def fd.commands(+args: List<&2, String>, ws: List<&2, String>) -> List<&2, List<&2, String>>:
  match ws:
    case Nil{}:
      []
    case +n <> +t:
      run_on(n <> t, Model.inside(Model.or_dot(Text.drop(Model.ops_of(fd.opts(List.take(&2, String, args, Nat.sub(List.length(&2, String, args), List.length(&2, String, n <> t))))), 1n))), False{}, Text.pick.s(String.contains(Text.spaced(n <> t), "{"), "{}", ""))

def find(+ws: List<&2, String>, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  +dirs = Model.or_dot(find.starts(ws, False{}, []))
  Model.join(Model.paths(dirs, Model.AKind.ListDir{}, cwds, home), Model.pick(Text.elem("-delete", ws), find.delete(find.all(ws), dirs, cwds, home), Model.nothing()))

# ---------------------------------------------------------------------------
# curl and wget write files. They send what a file holds: -d @file, -H @file,
# --data-urlencode name@file, and in a form name=@file or name=<file, with ;type= behind it.


# the file that the value v of a flag names. k: d for -d and -H, F for a form, u for
# --data-urlencode
def sent.k(k: String, +v: String, +form: Text.Cut, name: Text.Cut) -> List<&2, String>:
  match k form name:
    case "d" _ _:
      Text.pick.l(String.starts_with(v, "@"), [String.drop(v, 1n)], [])
    case "H" _ _:
      Text.pick.l(String.starts_with(v, "@"), [String.drop(v, 1n)], [])
    case "F" Text.Cut{n, +t, has} _:
      Text.pick.l(String.starts_with(t, "@") || String.starts_with(t, "<"), [Text.head(Text.cut(String.drop(t, 1n), 59))], [])
    case "u" _ Text.Cut{n, t, has}:
      Text.pick.l(has && Bool.not(Text.has_char(n, '=')), [t], [])
    case _ _ _:
      []

def sent(xs: List<&2, T.Arg>) -> List<&2, String>:
  match xs:
    case Nil{}:
      []
    case T.Arg{k, +v} <> t:
      List.append(&2, String, sent.k(k, v, Text.cut(v, 61), Text.cut(v, 64)), sent(t))

# an x does not count
def net_longs() -> List<&2, T.Arg>:
  T.Arg{"--output=", "o"} <> T.Arg{"--output-document=", "O"} <> T.Arg{"--remote-name", "O"} <> T.Arg{"--directory-prefix=", "P"} <> T.Arg{"--dump-header=", "D"} <> T.Arg{"--cookie-jar=", "c"} <> T.Arg{"--data-urlencode=", "u"} <> T.Arg{"--form=", "F"} <> List.append(&2, T.Arg, Model.valued(["--upload-file", "--config", "--post-file", "--body-file", "--input-file"], "i"), List.append(&2, T.Arg, Model.valued(["--data", "--data-binary", "--data-ascii", "--json", "--header"], "d"), Model.valued(["--data-raw", "--form-string", "--request", "--user", "--user-agent", "--url", "--max-time", "--connect-timeout", "--retry", "--write-out", "--post-data", "--timeout", "--tries"], "x")))

# wget writes a file in the folder of the shell unless -O or -P is there, curl if -O is
def saves(+wget: Bool, +fl: String) -> Bool:
  (wget && Bool.not(Text.has_any(fl, "OP"))) || (Bool.not(wget) && Text.has_char(fl, 'O'))

def net(o: Model.Opts, +out: String, in: String, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match o:
    case Model.Opts{fl, +vs, ops}:
      Model.join_all([Model.inert(), Model.paths(Model.vals(vs, out), Model.AKind.Write{}, cwds, home), Model.paths(Text.pick.l(saves(Text.has_char(out, 'O'), fl) && Bool.not(List.is_empty(&2, String, ops)), Model.inside(["."]), []), Model.AKind.Write{}, cwds, home), Model.paths(List.append(&2, String, Model.vals(vs, in), sent(vs)), Model.AKind.Read{}, cwds, home)])

# ---------------------------------------------------------------------------
# npm and its like

type Npm is Data:
  Npm.Install{}
  Npm.Run{}
  Npm.Script{}
  Npm.Tells{}               # or removes a package
  Npm.Other{}

def npm_commands() -> List<&2, Model.Row<Npm>>:
  [Model.Row{["install", "i", "add", "ci"], Npm.Install{}},
   Model.Row{["run", "run-script"], Npm.Run{}},
   Model.Row{["test", "t", "start", "stop", "restart"], Npm.Script{}},
   Model.Row{["ls", "list", "view", "info", "show", "v", "outdated", "root", "prefix", "why", "rm", "remove", "uninstall", "un"], Npm.Tells{}}]

def npm.run(ops: List<&2, String>) -> T.Meaning:
  match ops:
    case Nil{}:
      Model.inert()
    case n <> t:
      T.Known{[T.RunScript{n}]}

def npm.k(k: Npm, sub: String, ops: List<&2, String>) -> T.Meaning:
  match k:
    case Npm.Install{}:
      T.Known{[T.NpmInstall{ops}]}
    case Npm.Run{}:
      npm.run(ops)
    case Npm.Script{}:
      T.Known{[T.RunScript{sub}]}
    case Npm.Tells{}:
      Model.inert()
    case Npm.Other{}:
      Model.unknown("what npm " ++ sub ++ " does is not known")

def npm(o: Model.Opts) -> T.Meaning:
  match o:
    case Model.Opts{fl, vs, Nil{}}:
      Model.inert()
    case Model.Opts{fl, vs, +sub <> ops}:
      npm.k(Model.find(Npm, npm_commands(), sub, Npm.Other{}), sub, ops)

# ---------------------------------------------------------------------------

# one word that asks for the version or the help
def tells(args: List<&2, String>) -> Bool:
  match args:
    case Con{x, Nil{}}:
      Text.elem(x, ["--version", "-v", "-V", "-version", "version", "--help"])
    case _:
      False{}

# text: what the program reads from its input, "" when that is not known
def prog.k(p: Prog, name: String, +args: List<&2, String>, +text: String, +cwds: List<&2, String>, +home: String) -> T.Meaning:
  match p:
    case Prog.Inert{}:
      Model.inert()
    case Prog.Reads{n, given, tree, val, long}:
      reads(Model.parse(val, long, args), n, given, tree, cwds, home)
    case Prog.Sort{}:
      sort(Model.parse("ktSTo", T.Arg{"--output=", "o"} <> Model.valued(["--key", "--field-separator", "--buffer-size", "--temporary-directory", "--parallel"], "k"), args), cwds, home)
    case Prog.Lists{val}:
      lists(Model.parse(val, [], args), 0n, cwds, home)
    case Prog.Fd{}:
      lists(fd.opts(args), 1n, cwds, home)
    case Prog.Each{k, val, long}:
      each(Model.parse(val, long, args), k, cwds, home)
    case Prog.Rm{}:
      rm(Model.parse("", [T.Arg{"--recursive", "r"}], Model.full(args, [T.Arg{"--recursive", "r"}], [])), cwds, home)
    case Prog.Cp{val}:
      cp(Model.parse(val, copy_longs(), args), cwds, home)
    case Prog.Mv{}:
      mv(Model.parse("tSmog", copy_longs(), args), cwds, home)
    case Prog.Ln{}:
      ln(Model.parse("tSmog", copy_longs(), args), cwds, home)
    case Prog.Sed{}:
      sed(Model.parse("efl", in_place(), args), cwds, home)
    case Prog.Yq{}:
      sed(Model.parse("efl", in_place(), yq(args)), cwds, home)
    case Prog.Jq{}:
      reads(Model.parse("Lf", [T.Arg{"--indent=", "L"}, T.Arg{"--from-file=", "f"}], jq(args, 0n, [], [])), 1n, "f", "", cwds, home)
    case Prog.Awk{}:
      awk(Model.parse("Fvfi", [T.Arg{"--file=", "f"}], args), cwds, home)
    case Prog.Dd{}:
      dd(args, cwds, home)
    case Prog.Patch{}:
      patch(Model.parse("pidorDFBYzgV", [], args), cwds, home)
    case Prog.Perl{}:
      Model.join(searched(False{}, code(args, False{}, "", False{}, text)), perl(Model.parse("eEIMm", [], args), cwds, home))
    case Prog.Find{}:
      find(args, cwds, home)
    case Prog.Net{out, in, val}:
      net(Model.parse(val, net_longs(), args), out, in, cwds, home)

    case Prog.Npm{}:
      Model.pick(Text.elem("-e", args), searched(False{}, code(args, False{}, "", False{}, text)), npm(Model.parse("wC", [T.Arg{"--prefix=", "C"}, T.Arg{"--workspace=", "w"}, T.Arg{"--filter=", "w"}], args)))
    case Prog.Runs{}:
      Model.unknown(name ++ " runs code that is not read")
    case Prog.Code{}:
      Model.pick(tells(args), Model.inert(), searched(False{}, code(args, False{}, "", False{}, text)))
    case Prog.Away{}:
      Model.unknown(name ++ " works somewhere else")
    case Prog.Torn{}:
      searched(True{}, text)
    case Prog.Other{}:
      Model.unknown("the command " ++ name ++ " is not known")

def language(+name: String) -> String:
  Text.pick.s(String.starts_with(name, "python"), "python", name)

def prog(name: String) -> Prog:
  Model.find(Prog, programs(), language(name), Prog.Other{})
