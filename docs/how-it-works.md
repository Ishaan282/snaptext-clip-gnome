# How SnapText works

SnapText runs inside GNOME Shell, so it can call GNOME's functions directly. Tesseract, which reads the text, is a separate program that SnapText starts when needed.

```text
Shortcut → Dimmed screen → Drag → Screenshot → Tesseract → Highlight → Clipboard
 GNOME         GNOME                 GNOME        OCR         GNOME       GNOME
```

**1. You log in.**
GNOME loads `extension.js` and calls `enable()`. SnapText asks GNOME for a panel icon with `Main.panel.addToStatusArea()` and for the shortcut with `Main.wm.addKeybinding()`. Then it waits; nothing runs in the background.

**2. You press `Super` + `Shift` + `T`.**
GNOME calls `_toggleOverlay()`, which calls `open()` in `ui/selection.js`. This puts a dimmed layer over the screen with `Main.uiGroup.add_child()` and takes over the mouse and keyboard with `Main.pushModal()`.

**3. You drag over some text.**
`_onButtonPress()`, `_onMotion()` and `_onButtonRelease()` follow the mouse and draw the selection. When you let go, `_extractText()` in `extension.js` takes over.

**4. SnapText takes a picture of that area.**
The dimmed layer turns invisible for a moment, and `captureArea()` in `capture/screenshot.js` calls GNOME's `Shell.Screenshot.screenshot_area()`. The picture stays in memory and is never saved or uploaded.

**5. Tesseract reads the picture.**
`recognizeText()` in `services/ocr.js` starts Tesseract with `Gio.SubprocessLauncher`, as if you had run this in a terminal:

```sh
tesseract stdin stdout -l eng --psm 11 -c thresholding_method=0 tsv
```

It sends the picture in through `stdin` and gets a table of words and their positions back through `stdout`. `-l eng` is the language from Settings. Tesseract then exits.

**6. The words are highlighted.**
`_parseTsv()` turns the table into lines of words, and `showResult()` draws a colored box over each line. Dragging calls `_select()` to select only that part, letter by letter. Letter positions are estimated from each word's box.

**7. The text is copied.**
`copyText()` in `services/clipboard.js` calls GNOME's `St.Clipboard.set_text()`. This happens right away, or when you press a copy button if **Copy immediately** is off.

**8. You close it.**
`close()` removes the layer and gives the mouse and keyboard back with `Main.popModal()`. SnapText goes back to waiting.

**If something goes wrong,** such as a missing language, SnapText closes the layer and shows the reason with `Main.notify()`. Recognition is stopped after 30 seconds.

## File flow

GNOME starts everything. It reads `metadata.json` to check the GNOME version, imports `extension.js`, creates the class it exports, and calls `enable()`. No SnapText file starts `extension.js` itself.

```text
GNOME Shell
├── metadata.json               name, supported GNOME versions
├── stylesheet.css              colors and spacing, loaded by GNOME
└── extension.js                main file: starts and connects everything
    ├── schemas/                settings and defaults
    ├── icons/                  panel icon
    ├── ui/selection.js         the overlay: everything you see and click
    ├── capture/screenshot.js   takes the picture
    ├── services/ocr.js         runs Tesseract
    └── services/clipboard.js   copies the text

GNOME extension settings (separate process)
└── prefs.js                    settings window, uses the same schemas/
```

The files under `extension.js` don't import each other. `ui/selection.js` reports back through functions that `extension.js` gives it:

| You do this | `ui/selection.js` calls | `extension.js` then |
| --- | --- | --- |
| Finish a selection | `onSelection` | Captures the area and reads the text |
| Press a copy button | `onCopy` | Copies the text and closes the overlay |
| Go back or start a new selection | `onReset` | Stops the current recognition |
| Close the overlay | `onClose` | Stops recognition and forgets the overlay |
