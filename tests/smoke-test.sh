#!/usr/bin/env bash
# Runs a SnapText package in a headless GNOME Shell with its own home, settings
# and D-Bus, so a crash cannot affect the real session.
# Usage: smoke-test.sh PACKAGE.zip   (KEEP=dir keeps logs and screenshots there)
set -euo pipefail

package=$(readlink -f "$1")
here=$(dirname "$(readlink -f "$0")")
root=${KEEP:-$(mktemp -d)}

# The session's document portal can leave a dead FUSE mount in the runtime
# directory, which rm cannot remove. Cleanup must not change the test's result.
cleanup() {
    fusermount3 -u -z "$root/run/doc" 2>/dev/null || true
    [ -n "${KEEP:-}" ] || rm -rf "$root" || true
}
trap cleanup EXIT

export HOME=$root/home XDG_RUNTIME_DIR=$root/run
export XDG_CONFIG_HOME=$HOME/.config XDG_DATA_HOME=$HOME/.local/share XDG_CACHE_HOME=$HOME/.cache
export GSETTINGS_BACKEND=keyfile SNAPTEXT_TEST_DIR=$root
unset DISPLAY WAYLAND_DISPLAY XDG_SESSION_ID DBUS_SESSION_BUS_ADDRESS
mkdir -p "$HOME" "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"

driver=$XDG_DATA_HOME/gnome-shell/extensions/snaptext-test@local
mkdir -p "$driver"
cp "$here/smoke-extension.js" "$driver/extension.js"
version=$(gnome-shell --version | grep -oE '[0-9]+' | head -1)
echo '{"uuid":"snaptext-test@local","name":"SnapText test","description":"Test","shell-version":["'"$version"'"]}' > "$driver/metadata.json"

cat > "$root/session.sh" <<'SESSION'
gnome-extensions install --force "$1"
gsettings set org.gnome.shell enabled-extensions "['snaptext@ishaan', 'snaptext-test@local']"
gsettings set org.gnome.shell welcome-dialog-last-shown-version 999
gsettings set org.gnome.desktop.interface enable-hot-corners false
gnome-shell --headless --no-x11 --wayland-display snaptext-test --virtual-monitor 1280x900 &
shell=$!
for _ in $(seq 120); do
    [ ! -e "$SNAPTEXT_TEST_DIR/result" ] || break
    kill -0 "$shell" 2>/dev/null || break
    sleep 0.5
done
kill "$shell" 2>/dev/null
wait "$shell"
SESSION
dbus-run-session -- bash "$root/session.sh" "$package" > "$root/log" 2>&1 || true

if [ -e "$root/result" ]; then
    cat "$root/result"
    ! grep -q '^FAIL' "$root/result" && exit 0
else
    echo "FAIL  GNOME Shell crashed or did not finish"
fi
echo "--- GNOME Shell log"
grep -iE -A4 'snaptext' "$root/log" | tail -40 || true
exit 1
