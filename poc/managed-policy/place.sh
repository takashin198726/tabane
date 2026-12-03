#!/bin/sh
# Stands in for an MDM on a Mac that has none: places a policy file as a managed preference of the
# current user, swaps it for a second one, then removes what it placed (also on Ctrl+C).
#
#   sudo sh poc/managed-policy/place.sh <first.plist> <second.plist> [seconds between steps]
#
# The files are the <domain>.plist that policy.mjs writes; the domain is taken from the file name.
# Only a file named for an extension's policy is accepted, and one already in place is left alone.
set -eu
U="${SUDO_USER:?run with sudo}"
FIRST="${1:?first .plist}"
SECOND="${2:?second .plist}"
WAIT="${3:-90}"
NAME="$(basename "$FIRST")"
[ "$NAME" = "$(basename "$SECOND")" ] || { echo "both files must be named <domain>.plist for the same domain" >&2; exit 1; }
echo "$NAME" | grep -Eq '^[A-Za-z0-9.-]+\.extensions\.[a-p]{32}\.plist$' || { echo "$NAME is not <browser domain>.extensions.<extension id>.plist" >&2; exit 1; }
echo "$WAIT" | grep -Eq '^[0-9]+$' || { echo "seconds must be a whole number" >&2; exit 1; }
[ -r "$FIRST" ] && [ -r "$SECOND" ] || { echo "cannot read the policy files" >&2; exit 1; }
DIR="/Library/Managed Preferences/$U"
FILE="$DIR/$NAME"
[ ! -e "$FILE" ] && [ ! -e "/Library/Managed Preferences/$NAME" ] || { echo "a managed preference for $NAME is already in place; not touching it" >&2; exit 1; }
place() { cp "$1" "$FILE.tmp"; mv "$FILE.tmp" "$FILE"; killall cfprefsd 2>/dev/null || true; }
cleanup() {
  rm -f "$FILE" "$FILE.tmp"
  rmdir "$DIR" "/Library/Managed Preferences" 2>/dev/null || true
  killall cfprefsd 2>/dev/null || true
  echo "removed $FILE"
}
trap cleanup EXIT
mkdir -p "$DIR"
place "$FIRST"; echo "1/3 placed $FIRST; waiting $WAIT s"; sleep "$WAIT"
place "$SECOND"; echo "2/3 swapped in $SECOND; waiting $WAIT s"; sleep "$WAIT"
echo "3/3 removing"
