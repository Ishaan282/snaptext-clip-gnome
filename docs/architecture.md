# Architecture

These are my notes on how SnapText is put together. For the step-by-step flow, see [how-it-works.md](how-it-works.md). To install or fix it, see [INSTALL.md](INSTALL.md).

## The big picture

SnapText is a GNOME Shell extension, so my code runs inside GNOME Shell itself. That lets me draw over the whole screen, but it also means a bad bug can take down the desktop.

Two things run separately:

- **Tesseract**, which reads the text. I start it for each selection, and it exits when it's done.
- **The settings window** (`prefs.js`).

## The files

| File | What it does |
| --- | --- |
| `extension.js` | The main file. It connects everything else |
| `ui/selection.js` | The overlay: selecting an area, highlights and buttons |
| `capture/screenshot.js` | Takes a picture of the selected area |
| `services/ocr.js` | Runs Tesseract and reads its output |
| `services/clipboard.js` | Copies text |
| `prefs.js` | The settings window |
| `stylesheet.css` | How the overlay looks |
| `schemas/` | Settings and their default values |

## The flow

```text
shortcut → overlay → drag → screenshot → Tesseract → highlights → clipboard
```

The overlay doesn't capture or read anything itself. It tells `extension.js` what I did:

- `onSelection`: I selected an area, so read it.
- `onReset`: I'm selecting again, so stop the current reading.
- `onCopy`: I pressed copy, so copy the words and close.
- `onClose`: the overlay closed, so clean up.

## Things to remember

- **Missing settings crash GNOME.** A new setting goes in `schemas/` and in `REQUIRED_KEYS` in `extension.js`.
- **The overlay holds the mouse and keyboard.** If something in it fails, it has to close, or the screen stays blocked.
- **The overlay must not be in the screenshot.** I make it transparent for a moment instead of hiding it, because hiding it would lose the mouse and keyboard.
- **Old results are ignored.** Starting a new selection cancels the previous reading, and reading stops after 30 seconds.
- **Word positions are fractions of the picture**, so highlights don't depend on the screen's scale. I haven't tested multiple monitors or scaling yet.

## Privacy

The picture stays in memory and is never saved or uploaded. The copied text is on the clipboard, so other apps such as a clipboard manager can see it.
