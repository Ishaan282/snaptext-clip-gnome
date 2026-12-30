# SnapText

Copy text from anything on your screen: images, videos, error dialogs, apps that don't let you select.

I run Fedora 45 with GNOME 51 and missed the Windows Text Extractor (`Win` + `Shift` + `T`). I couldn't find an official extension that did this on GNOME 51, so I built one.

Everything runs on your computer. Text recognition uses [Tesseract](https://github.com/tesseract-ocr/tesseract); nothing is uploaded and no screenshots are saved.

## Install

```sh
sudo dnf install tesseract tesseract-langpack-eng
./install.sh
```

Then log out and back in. The installer first tests SnapText in a separate, invisible GNOME session, so a broken version never reaches your desktop.

Updating, reinstalling, uninstalling and moving to a new GNOME version are covered in [docs/INSTALL.md](docs/INSTALL.md).

## Use

1. Press `Super` + `Shift` + `T`, or choose **Select text** from the panel icon.
2. Drag over the text. It is highlighted and copied right away.
3. To copy only a part, drag across those words and press the small copy button or `Ctrl` + `C`.

| Action | How |
| --- | --- |
| Select all recognized text | `Ctrl` + `A` |
| Copy everything | **Copy all text** |
| Pick another area | Back button, or drag outside the text |
| Close | `Esc`, right-click, or the close button |

## Settings

Open **Settings** from the panel icon, or SnapText's row in the Extensions app. You can change the shortcut, panel icon, confirmations, automatic copying, line joining, highlight color, dimming and languages.

**Low-contrast mode** finds more faint or dimmed text, but can misread clear text, so it is off by default.

To add a language, install its package (for example `sudo dnf install tesseract-langpack-deu`) and reopen Settings.

## Known limits

- Multiple monitors and display scaling have not been tested yet.
- Very small or faint text can be missed.

## Code layout

For a plain-language overview, see [docs/how-it-works.md](docs/how-it-works.md).

| Path | Purpose |
| --- | --- |
| [extension.js](extension.js) | Start and stop, panel icon, shortcut, recognition job |
| [ui/selection.js](ui/selection.js) | Fullscreen overlay and text selection |
| [capture/screenshot.js](capture/screenshot.js) | Captures the selected area in memory |
| [services/ocr.js](services/ocr.js) | Runs Tesseract and reads word positions |
| [prefs.js](prefs.js) | Settings window |
| [schemas/](schemas/) | Settings and their defaults |
| [tests/](tests/) | The test that the installer runs |
