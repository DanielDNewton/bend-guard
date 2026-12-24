#!/bin/sh
# git before 2.54 takes all its hooks from one folder. While a push rule is in
# force that is a folder of bend-guard, with this file under the name of each
# hook. It starts the hook that git would have started without bend-guard.

nl='
'

# git itself says where that one is, once bend-guard's setting is cut out. One mark
# stays: older versions of git take no space at the start or the end.
mark="'bend-guard.hook=1'"
hook=$(
  export GIT_CONFIG_PARAMETERS="${GIT_CONFIG_PARAMETERS%%"$mark"*}$mark${GIT_CONFIG_PARAMETERS##*"$mark"}"
  exec git rev-parse --git-path hooks 2>/dev/null
)/${0##*/}

start() {
  # A repository can name this folder in its own settings.
  [ "$hook" -ef "$0" ] && exit 0
  if [ "$OS" = Windows_NT ]; then
    # As git for Windows does it: it starts every hook that is there, with the
    # program of the #! line from PATH, by its name alone.
    [ -e "$hook" ] || exit 0
    IFS= read -r line <"$hook"
    case $line in
      '#!'*/*) line=${line##*/} ;;
      '#!'*\\*) line=${line##*\\} ;;
      *) line= ;;
    esac
    [ -z "$line" ] || exec "${line%%[!A-Za-z0-9._+-]*}" "$hook" "$@"
  else
    [ -x "$hook" ] || exit 0
  fi
  exec "$hook" "$@"
}

[ "${0##*/}" = pre-push ] || start "$@"

lines=$(cat)
lines=${lines:+$lines$nl}
printf '%s' "$lines" | . "${0%/*}/push.sh" || exit 1
printf '%s' "$lines" | start "$@"
