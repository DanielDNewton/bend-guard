# bend-guard: looks for a recursive delete in code that is not read: rmtree and its like, and
# rmSync or rm( with recursive. A command for a shell in it, such as rm -rf, counts when the
# text is one for a shell, or after a word that starts a program.

import Base
import ./Text.bend as Text

# Yes: found. Shell: the words of a delete command follow. Script: the arguments
# of rmSync or rm( follow.
type Seen is Data:
  Seen.No{}
  Seen.Shell{}
  Seen.Script{}
  Seen.Yes{}

def is_flag(c: Char) -> Bool:
  match c:
    case Chr{114}:
      True{}
    case Chr{102}:
      True{}
    case Chr{105}:
      True{}
    case Chr{118}:
      True{}
    case Chr{100}:
      True{}
    case _:
      False{}

# w holds only flags of rm: r f i v d
def flags(w: String, acc: Bool) -> Bool:
  match w:
    case SNil{}:
      acc
    case SCon{c, t}:
      flags(t, acc && is_flag(c))

# -r, -rf, -Rfv; the start of -Recurse or --recursive; /s
def recursive(+w: String) -> Bool:
  (String.starts_with(w, "-") && String.contains(w, "r") && flags(String.drop(w, 1n), True{})) || (String.starts_with(w, "-r") && String.starts_with("-recurse", w)) || (String.starts_with(w, "--r") && String.starts_with("--recursive", w)) || String.eq(w, "/s")

def pick(b: Bool, x: Seen, y: Seen) -> Seen:
  match b:
    case True{}:
      x
    case False{}:
      y

# a word that starts a program in Python, JavaScript, Ruby, Perl or PHP
def starts(+w: String) -> Bool:
  Text.elem(w, ["exec", "execsync", "execfile", "execfilesync", "spawn", "spawnsync", "system", "popen", "subprocess", "check_call", "check_output", "child_process", "passthru", "shell_exec"])

# w stands on its own, whatever came before it. shell: commands for a shell count. used:
# what comes after w makes it a call, or the name of a module.
def fresh(+w: String, +shell: Bool, used: Bool, was: Seen) -> Seen:
  pick(Text.elem(w, ["rmtree", "remove_tree", "rm_rf", "rm_r"]) || (String.eq(w, "rimraf") && (shell || used)), Seen.Yes{}, pick(Text.elem(w, ["rmsync", "rmdirsync"]), Seen.Script{}, pick(Text.elem(w, ["rm", "/rm", "remove-item", "ri", "rmdir", "rd", "del", "erase"]), Seen.Shell{}, was)))

# after the word w (lower case)
def word(+w: String, +shell: Bool, used: Bool, s: Seen) -> Seen:
  match s:
    case Seen.Yes{}:
      Seen.Yes{}
    case Seen.No{}:
      fresh(w, shell, used, Seen.No{})
    case Seen.Shell{}:
      pick(shell && recursive(w), Seen.Yes{}, fresh(w, shell, used, Seen.Shell{}))
    case Seen.Script{}:
      pick(String.eq(w, "recursive"), Seen.Yes{}, fresh(w, shell, used, Seen.Script{}))

# what a character is to the scan
type C is Data:
  C.Word{}      # a letter, a digit, - or _
  C.Slash{}
  C.Tick{}      # ` ends a line of PowerShell that goes on, as \ does in bash
  C.Open{}
  C.Dot{}       # . and the quotes
  C.Line{}
  C.Semi{}
  C.Pipe{}      # & and |
  C.Other{}

def c.mark(c: Char) -> C:
  match c:
    case Chr{47}:
      C.Slash{}
    case Chr{92}:
      C.Slash{}
    case Chr{96}:
      C.Tick{}
    case Chr{40}:
      C.Open{}
    case Chr{46}:
      C.Dot{}
    case Chr{39}:
      C.Dot{}
    case Chr{34}:
      C.Dot{}
    case Chr{10}:
      C.Line{}
    case Chr{59}:
      C.Semi{}
    case Chr{38}:
      C.Pipe{}
    case Chr{124}:
      C.Pipe{}
    case _:
      C.Other{}

def in_word(c: Char) -> Bool:
  match c:
    case Chr{+x}:
      (U32.is_lt(96, x) && U32.is_lt(x, 123)) || (U32.is_lt(47, x) && U32.is_lt(x, 58)) || U32.is_eq(x, 45) || U32.is_eq(x, 95)

def c.k(w: Bool, c: C) -> C:
  match w:
    case True{}:
      C.Word{}
    case False{}:
      c

# c in lower case
def c.of(+c: Char) -> C:
  c.k(in_word(c), c.mark(c))

# after a character between words. A ( right after rm makes it a call (joined: a word
# stands before it). A command ends at ; & | and at the end of its line, unless the
# line goes on (esc: \ or ` came before).
def between(s: Seen, k: C, joined: Bool, esc: Bool) -> Seen:
  match s k joined esc:
    case Seen.Shell{} C.Open{} True{} _:
      Seen.Script{}
    case Seen.Shell{} C.Line{} _ False{}:
      Seen.No{}
    case Seen.Shell{} C.Semi{} _ _:
      Seen.No{}
    case Seen.Shell{} C.Pipe{} _ _:
      Seen.No{}
    case Seen.Script{} C.Semi{} _ _:
      Seen.No{}
    case x _ _ _:
      x

def is_yes(s: Seen) -> Bool:
  match s:
    case Seen.Yes{}:
      True{}
    case _:
      False{}

def is_use(k: C) -> Bool:
  match k:
    case C.Open{}:
      True{}
    case C.Dot{}:
      True{}
    case _:
      False{}

def next.seen(k: C, has: Bool, cur: String, shell: Bool, s: Seen, esc: Bool) -> Seen:
  match k has:
    case C.Word{} _:
      s
    case +x True{}:
      between(word(cur, shell, is_use(x), s), x, True{}, esc)
    case x False{}:
      between(s, x, False{}, esc)

def slash(fresh: Bool) -> String:
  match fresh:
    case True{}:
      "/"
    case False{}:
      ""

# A / after a space starts a word (/s); in a path it only ends one, so that the last
# word of /bin/rm is rm.
def next.cur(k: C, c: Char, +cur: String) -> String:
  match k:
    case C.Word{}:
      SCon{c, cur}
    case C.Slash{}:
      slash(String.is_empty(cur) || String.eq(cur, "/"))
    case _:
      ""

def is_esc(k: C) -> Bool:
  match k:
    case C.Slash{}:
      True{}
    case C.Tick{}:
      True{}
    case _:
      False{}

# the word before c, "" when it goes on
def ended(k: C, cur: String) -> String:
  match k:
    case C.Word{}:
      ""
    case _:
      String.reverse(cur)

# cur: the word so far, reversed
def go(s: String, +cur: String, +shell: Bool, seen: Seen, esc: Bool) -> Bool:
  match s:
    case SNil{}:
      is_yes(next.seen(C.Other{}, Bool.not(String.is_empty(cur)), String.reverse(cur), shell, seen, esc))
    case SCon{c, t}:
      +l = Char.to_lower(c)
      +k = c.of(l)
      +w = ended(k, cur)
      go(t, next.cur(k, l, cur), shell || starts(w), next.seen(k, Bool.not(String.is_empty(cur)), w, shell, seen, esc), is_esc(k))

def recursive_delete(shell: Bool, text: String) -> Bool:
  go(text, "", shell, Seen.No{}, False{})
