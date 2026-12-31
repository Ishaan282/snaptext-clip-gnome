#!/usr/bin/env bash
# Installs, updates or removes SnapText. See docs/INSTALL.md.
set -euo pipefail

cd "$(dirname "$(readlink -f "$0")")"
UUID=snaptext@ishaan

die() { echo "Error: $*" >&2; exit 1; }

usage() {
    cat <<USAGE
Usage: ./install.sh [--distro NAME] [option]

  (no option)    Test, then install or update SnapText
  --skip-check   Install without the test
  --check        Only run the test; installs nothing
  --port         Add the installed GNOME version to metadata.json if the test
                 passes on it, then install
  --uninstall    Remove SnapText (settings are kept)

  --distro NAME  fedora, arch, debian or ubuntu; only changes the
                 command suggested for a missing tool (default: detected)
USAGE
}

detect_distro() {
    (
        . /etc/os-release 2>/dev/null
        for id in ${ID:-} ${ID_LIKE:-}; do
            case $id in
                fedora|arch|debian|ubuntu) echo "$id"; exit ;;
            esac
        done
    )
}

# Prints the command that installs tool $1 on $distro.
install_hint() {
    local command package
    case $distro in
        fedora) command='sudo dnf install' ;;
        arch) command='sudo pacman -S' ;;
        debian|ubuntu) command='sudo apt install' ;;
        *) echo "Install '$1' with your package manager."; return ;;
    esac
    case $distro:$1 in
        *:gnome-shell|*:gnome-extensions) package=gnome-shell ;;
        debian:glib-compile-schemas|ubuntu:glib-compile-schemas) package=libglib2.0-bin ;;
        *:glib-compile-schemas) package=glib2 ;;
        arch:python3) package=python ;;
        *:python3) package=python3 ;;
        fedora:tesseract) package='tesseract tesseract-langpack-eng' ;;
        arch:tesseract) package='tesseract tesseract-data-eng' ;;
        debian:tesseract|ubuntu:tesseract) package='tesseract-ocr tesseract-ocr-eng' ;;
    esac
    echo "Run: $command $package"
}

need() {
    command -v "$1" >/dev/null || die "'$1' is missing. $(install_hint "$1")"
}

shell_version() {
    gnome-shell --version | grep -oE '[0-9]+' | head -1
}

supports() {
    python3 - "$1" <<'PY'
import json, sys
sys.exit(sys.argv[1] not in json.load(open('metadata.json'))['shell-version'])
PY
}

add_version() {
    python3 - "$1" "$2" <<'PY'
import json, sys
path, version = sys.argv[1:]
data = json.load(open(path))
if version not in data['shell-version']:
    data['shell-version'].append(version)
with open(path, 'w') as file:
    json.dump(data, file, indent=2)
    file.write('\n')
PY
}

# Builds the package into directory $1 from source directory $2.
build() {
    glib-compile-schemas --strict --dry-run "$2/schemas"
    gnome-extensions pack --force --out-dir="$1" \
        --extra-source=capture --extra-source=services \
        --extra-source=ui --extra-source=icons "$2"
}

# The Shell only learns about a new extension at login, so on a first install
# "gnome-extensions enable" fails and the setting is changed directly.
enable_extension() {
    gnome-extensions enable "$UUID" 2>/dev/null && return
    python3 - "$UUID" <<'PY'
import ast, subprocess, sys
key = ['org.gnome.shell', 'enabled-extensions']
value = subprocess.check_output(['gsettings', 'get', *key], text=True).strip()
enabled = ast.literal_eval(value.removeprefix('@as '))
if sys.argv[1] not in enabled:
    subprocess.check_call(['gsettings', 'set', *key, str(enabled + [sys.argv[1]])])
PY
}

mode=install
distro=
while [ $# -gt 0 ]; do
    case $1 in
        -h|--help) usage; exit ;;
        --distro) [ $# -gt 1 ] || die "--distro needs a name."; distro=$2; shift ;;
        --distro=*) distro=${1#*=} ;;
        install|--skip-check|--check|--port|--uninstall) mode=$1 ;;
        *) usage >&2; exit 2 ;;
    esac
    shift
done
case $distro in
    '') distro=$(detect_distro) ;;
    fedora|arch|debian|ubuntu) ;;
    *) die "unknown distro '$distro'. Use fedora, arch, debian or ubuntu." ;;
esac

if [ "$mode" = --uninstall ]; then
    # Works without a running Shell, so it can be used from a text console.
    target="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"
    [ -e "$target" ] || die "SnapText is not installed."
    rm -rf "$target"
    echo "SnapText removed. Log out and back in to finish."
    exit
fi

[ "$(id -u)" -ne 0 ] || die "run this as your normal user, not with sudo."
for tool in gnome-shell gnome-extensions glib-compile-schemas python3 tesseract; do
    need "$tool"
done

version=$(shell_version)
if [ "$mode" != --port ] && ! supports "$version"; then
    die "SnapText is not marked as working on GNOME $version yet. Try: ./install.sh --port"
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/source"
cp -r metadata.json extension.js prefs.js stylesheet.css capture services ui icons schemas "$work/source/"
[ "$mode" != --port ] || add_version "$work/source/metadata.json" "$version"
build "$work" "$work/source"
package="$work/$UUID.shell-extension.zip"

if [ "$mode" != --skip-check ]; then
    echo "Testing on GNOME $version in a separate, invisible session..."
    tests/smoke-test.sh "$package" || die "the test failed, so nothing was installed."
fi
[ "$mode" != --check ] || exit 0
[ "$mode" != --port ] || add_version metadata.json "$version"

gnome-extensions install --force "$package"
enable_extension
echo "SnapText installed. Log out and back in to load it."
