# Installing and updating SnapText

SnapText is a GNOME Shell extension and needs GNOME 51.

## Requirements

| Distro | Install command |
| --- | --- |
| Fedora 45 | `sudo dnf install tesseract tesseract-langpack-eng` |
| Arch | `sudo pacman -S tesseract tesseract-data-eng` |
| Debian testing or unstable | `sudo apt install tesseract-ocr tesseract-ocr-eng` |
| Ubuntu 26.10 | `sudo apt install tesseract-ocr tesseract-ocr-eng` |

Then run `./install.sh`. It detects your distro to suggest the right command for a missing tool; to name it yourself, use `./install.sh --distro arch` (or `fedora`, `debian`, `ubuntu`).

## Commands

Run all commands from the project folder. After installing or updating, log out and back in, because GNOME on Wayland only loads extension code at login. Changes to settings apply right away.

| Task | Command |
| --- | --- |
| Install, update or reinstall | `./install.sh` |
| Test without installing | `./install.sh --check` |
| Install without the test | `./install.sh --skip-check` |
| Support a new GNOME version | `./install.sh --port` |
| Uninstall | `./install.sh --uninstall` |

## Add a language

English is installed with SnapText's requirements. To read text in another language (Fedora commands shown; other distros use the package names in the pattern above, such as `tesseract-data-hin` on Arch or `tesseract-ocr-hin` on Debian and Ubuntu):

1. Find its package:

   ```sh
   dnf search tesseract-langpack
   ```

2. Install it, for example Hindi:

   ```sh
   sudo dnf install tesseract-langpack-hin
   ```

3. Close and reopen SnapText's Settings, then turn on `hin` under **Languages**.

No logout is needed. Common codes: `hin` Hindi, `deu` German, `fra` French, `spa` Spanish, `jpn` Japanese, `chi_sim` Simplified Chinese, `ara` Arabic.

Turn on only the languages you need, because each one makes recognition slower. To check what is installed, run `tesseract --list-langs`.

## Change the code and update

1. Edit the files in the project folder, not the installed copy: installing replaces that copy.
2. Run `./install.sh`. If the test fails, nothing is installed and your current version stays.
3. Log out and back in.

Your settings are kept when you update, reinstall or uninstall. To reset them:

```sh
dconf reset -f /org/gnome/shell/extensions/snaptext/
```

If you add a setting, add its key to the file in `schemas/` **and** to `REQUIRED_KEYS` in `extension.js`. GNOME Shell crashes when an extension reads a key that doesn't exist; that list turns the crash into a normal error.

## Move to a new GNOME version

GNOME turns off extensions that don't list its version in `metadata.json`. After upgrading, for example to GNOME 52:

```sh
./install.sh --port
```

This tests SnapText on the new version. If it passes, `52` is added to `metadata.json` and SnapText is installed. If it fails, nothing changes and the GNOME log is shown. Fix the code, then run the command again.

GNOME publishes what changed for each release in its [porting guides](https://gjs.guide/extensions/). These are the parts most likely to break:

| GNOME feature | Used in |
| --- | --- |
| `Main.wm.addKeybinding`, `PanelMenu`, `PopupMenu` | `extension.js` |
| `Main.pushModal`, `Main.popModal`, pointer and key events | `ui/selection.js` |
| `Shell.Screenshot.screenshot_area` | `capture/screenshot.js` |
| `ExtensionPreferences`, Adwaita widgets | `prefs.js` |
| Virtual input and Shell internals | `tests/smoke-extension.js` |

A failure in the last row can mean that only the test needs updating.

## Fix problems

**See errors from SnapText**

```sh
journalctl --user -b -o cat /usr/bin/gnome-shell | grep -i -A5 snaptext
```

**All extensions turned off after login.** GNOME does this after a crash. Turn them back on with:

```sh
gsettings set org.gnome.shell disable-user-extensions false
```

**Can't log in.** Press `Ctrl` + `Alt` + `F3`, log in there, run `./install.sh --uninstall` from the project folder, then return with `Ctrl` + `Alt` + `F1`.

**The shortcut does nothing.** Another shortcut may use the same keys. Choose a different one in Settings.

**See what the test saw.** This keeps its log and screenshots:

```sh
mkdir -p /tmp/snaptext-test
KEEP=/tmp/snaptext-test ./install.sh --check
```
