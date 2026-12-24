# Checks a push against the rules. git writes a line for each branch or tag to
# standard input, and sends nothing when this ends with an error.

nl='
'

# Folders are compared with -ef: one folder can have several spellings. The shell of
# git for Windows calls some by names of its own (/tmp), without pwd -W.
in_project() {
  at=$(cd -P "$1" && { pwd -W 2>/dev/null || pwd; })
  until [ "$at/" -ef "$BEND_GUARD_ROOT" ]; do
    case $at in
      */*) at=${at%/*} ;;
      *) return 1 ;;
    esac
  done
}

repository() (
  CDPATH=
  cd "$1" && dir=$(git rev-parse --git-common-dir 2>/dev/null) && cd "$dir" && pwd -P
)

# The repository lies in the project, or it is the project's own one with a work
# tree somewhere else, or with the project as one of its folders. When the project's
# folder has another name by now, every repository counts.
is_ours() {
  [ -d "$BEND_GUARD_ROOT" ] || return 0
  this=$(repository .)
  in_project . || in_project "$this" ||
    [ "$this" -ef "$(unset GIT_DIR GIT_COMMON_DIR GIT_WORK_TREE; repository "$BEND_GUARD_ROOT")" ]
}

broken=
while IFS= read -r line; do
  # From the end: the first field can hold spaces (git push origin ":/a word:main").
  old=${line##* } line=${line% *}
  ref=${line##* } line=${line% *}
  new=${line##* }
  name=${ref#refs/heads/}
  if [ "$name" != "$ref" ]; then
    case "$nl$BEND_GUARD_NO_PUSH$nl" in
      *"$nl$name$nl"*)
        broken="a push to $name is against BEND_RULES.md. Push to another branch."
        break ;;
    esac
  fi
  # Only zeros: not on the remote yet (old), or to be deleted there (new). A deletion
  # replaces nothing.
  case "$BEND_GUARD_NO_FORCE:$old:$new" in
    1:*[!0]*:*[!0]*) ;;
    *) continue ;;
  esac
  instead="Push new commits on top, or to a new branch."
  case "$ref" in
    refs/tags/*) instead="Make a tag with a new name." ;;
    *)
      git --no-replace-objects merge-base --is-ancestor "$old" "$new" 2>/dev/null && continue
      if ! git cat-file -e "$old" 2>/dev/null; then
        broken="the remote has commits on $name that are not here, and a push that replaces them is against BEND_RULES.md. Run git pull first."
        break
      fi ;;
  esac
  broken="a push that replaces what is on the remote ($name) is against BEND_RULES.md. $instead"
  break
done

if [ -n "$broken" ] && is_ours; then
  echo "bend-guard: $broken" >&2
  exit 1
fi
exit 0
