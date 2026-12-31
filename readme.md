# SnapText

## Demo

![SnapText demo](media/snaptext-demo-1.gif)

Copy text from anything on your screen: images, videos, error dialogs, apps that don't let you select.

I run Fedora 45 with GNOME 51 and missed the Windows Text Extractor (`Win` + `Shift` + `T`). I couldn't find an official extension that did this on GNOME 51, so I built one.

Everything runs on your computer. Text recognition uses [Tesseract](https://github.com/tesseract-ocr/tesseract); nothing is uploaded and no screenshots are saved.

## Install

SnapText is **only a GNOME Shell extension** (GNOME 51); it doesn't work on KDE, Xfce or other desktops. On Fedora:

```sh
sudo dnf install tesseract tesseract-langpack-eng
./install.sh
```

For Arch, Debian and Ubuntu, see [docs/INSTALL.md](docs/INSTALL.md#requirements).

Then log out and back in. The installer first tests SnapText in a separate, invisible GNOME session, so a broken version never reaches your desktop.

Updating, reinstalling, uninstalling and moving to a new GNOME version are covered in [docs/INSTALL.md](docs/INSTALL.md).

## Use

1. Press `Super` + `Shift` + `T`, or choose **Select text** from the panel icon.
2. Drag over the text. It is highlighted and copied right away.
3. To copy only a part, drag across the text and press the small copy button or `Ctrl` + `C`.

| Action | How |
| --- | --- |
| Select all recognized text | `Ctrl` + `A` |
| Select a word or a line | Double-click or triple-click it |
| Grow or shrink the selection | Drag the round grips at either end |
| Copy everything | **Copy all text** |
| Pick another area | Back button, or drag outside the text |
| Close | `Esc`, right-click, or the close button |

## Settings

Open **Settings** from the panel icon, or SnapText's row in the Extensions app. You can change the shortcut, panel icon, confirmations, automatic copying, line joining, highlight color, dimming and languages.

**Low-contrast mode** finds more faint or dimmed text, but can misread clear text, so it is off by default.

To read other languages, see [Add a language](docs/INSTALL.md#add-a-language).

## Benchmarks

Text recognition (Tesseract) only:

| Selection | Typical time | Peak memory |
| --- | --- | --- |
| 2 short lines | 64 ms | 38 MB |
| 25 lines | 258 ms | 45 MB |
| 25 lines in a 1920×1080 selection | 281 ms | 54 MB |

Measured on an AMD Ryzen 5 220, with Tesseract 5.5.6, English, low-contrast mode off and one thread. Times are the median of 15 runs on generated images with black text on white. Memory is the highest `ru_maxrss` of the Tesseract process.

These are not limits: dense screens, more languages or low-contrast mode may need more. The figures exclude the screenshot, the highlights and GNOME Shell itself. Tesseract exits after each selection.

## Known limits

- Multiple monitors and display scaling have not been tested yet.
- Very small or faint text can be missed.

## Code layout

[docs/how-it-works.md](docs/how-it-works.md) explains the steps from shortcut to clipboard.

| Path | Purpose |
| --- | --- |
| [extension.js](extension.js) | Start and stop, panel icon, shortcut, recognition job |
| [ui/selection.js](ui/selection.js) | Fullscreen overlay and text selection |
| [capture/screenshot.js](capture/screenshot.js) | Captures the selected area in memory |
| [services/ocr.js](services/ocr.js) | Runs Tesseract and reads word positions |
| [prefs.js](prefs.js) | Settings window |
| [schemas/](schemas/) | Settings and their defaults |
| [tests/](tests/) | The test that the installer runs |

## Contributing

Contributions are welcome. Open an issue to discuss a bug or idea, or submit a pull request with an improvement. Contributions are licensed under GPL-3.0-or-later.

## License

SnapText is licensed under the GNU General Public License, version 3 or (at your option) any later version. See [LICENSE](LICENSE).
