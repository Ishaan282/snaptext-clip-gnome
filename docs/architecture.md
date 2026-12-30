# SnapText architecture

SnapText is a GNOME Shell 51 extension. You select an area of the screen, and SnapText reads the text in that area. A local Tesseract process does the optical character recognition (OCR).

This document tells you how the code operates. For installation and debug procedures, refer to the [README](../readme.md).

## 1. Runtime environment

The JavaScript code of the extension operates in the `gnome-shell` process. Thus, an error in the code can have an effect on the full desktop.

Only Tesseract operates in a different process. The extension starts one Tesseract process for each selected area. The process stops after it gives the result.

## 2. Components

| File | Function |
| --- | --- |
| [`extension.js`](../extension.js) | Starts and stops the extension, and controls each extraction job |
| [`ui/selection.js`](../ui/selection.js) | Shows the overlay, and lets you select an area and words |
| [`capture/screenshot.js`](../capture/screenshot.js) | Captures a screen area as PNG data in memory |
| [`services/ocr.js`](../services/ocr.js) | Starts Tesseract and reads its output |
| [`services/clipboard.js`](../services/clipboard.js) | Puts text on the clipboard |
| [`stylesheet.css`](../stylesheet.css) | Sets the appearance of the overlay |
| [`schemas/`](../schemas/) | Defines the settings and their default values |

GNOME Shell loads and unloads the stylesheet automatically.

## 3. Primary sequence

```mermaid
sequenceDiagram
    actor User
    participant E as extension.js
    participant O as SelectionOverlay
    participant C as captureArea
    participant T as tesseract
    User->>E: Push the shortcut
    E->>O: Make and open the overlay
    User->>O: Move the pointer to select an area
    O->>E: onSelection(region)
    E->>O: setCapturing(true)
    E->>C: captureArea(region)
    C-->>O: Show the overlay again
    C-->>E: PNG data
    E->>T: Send PNG data
    T-->>E: Send TSV text
    E->>E: Copy all text (if auto-copy is on)
    E->>O: showResult(lines)
    User->>O: Select words and copy them
    O->>E: onCopy(text)
    E->>O: close()
```

## 4. Start and stop of the extension

GNOME Shell calls `enable()` when you enable the extension. The function does these steps:

1. It gets the settings.
2. It makes sure that the key `snaptext-shortcut` is in the schema.
3. It adds the SnapText button to the top panel.
4. It registers the keyboard shortcut.

If the key is not in the schema, `enable()` throws an error. This check is necessary because a missing key stops all of GNOME Shell.

GNOME Shell calls `disable()` when you disable the extension. The function removes the shortcut and the panel button. It also closes the overlay and cancels the current job.

## 5. Operation of the overlay

The function `_toggleOverlay()` in `extension.js` opens the overlay. If the overlay is open, the function closes it.

The overlay sends events to `extension.js` through four callbacks:

| Callback | Event | Result |
| --- | --- | --- |
| `onSelection` | You select an area | Starts an extraction job |
| `onReset` | You start a new selection | Cancels the current job |
| `onCopy` | You copy words | Copies the text and closes the overlay |
| `onClose` | The overlay closes | Cancels the current job |

### 5.1 Open and close

The function `open()` makes one layer that includes all monitors. Then `Main.pushModal()` gives all pointer and keyboard input to this layer.

The function `close()` releases the input. It also disconnects the signals and removes the layer. A second call to `close()` has no effect.

These events close the overlay:

- You push `Esc`.
- You click the right mouse button.
- You click the close button.
- You push the shortcut again.
- The monitor layout changes.
- The Activities overview opens.

### 5.2 Mouse operation

When you push the left mouse button, `_onButtonPress()` examines the pointer position:

- If the pointer is on a toolbar, the toolbar receives the event.
- If the pointer is 6 pixels or less from a word, a word selection starts.
- In all other positions, a new area selection starts.

While you move the pointer, `_onMotion()` changes the selection. When you release the button, `_onButtonRelease()` completes it. The overlay ignores an area that has a width or height of less than 2 pixels.

### 5.3 Selection appearance

The function `_layoutSelection()` puts four dark rectangles around the selected area. The selected area stays clear. The function also draws a frame and corner marks.

### 5.4 Results

The function `showResult()` changes the position of each word into an overlay position. If no words are found, the toolbar shows `No text found`.

If words are found, the overlay selects all of them. You can then do these operations:

- To select some words, move the pointer across them with the left button pushed.
- To select all words, push `Ctrl`+`A`.
- To copy the selected words, push `Ctrl`+`C` or click the small copy button.
- To copy all words, click **Copy all text**.
- To select a different area, click the back button.

The function `_copy()` puts the words into lines again. It puts a space between words and a line break between lines.

## 6. Extraction job

The function `_extractText()` in `extension.js` controls the job:

1. It cancels the previous job.
2. It makes a job object with a `Gio.Cancellable`.
3. It makes the overlay transparent.
4. It calls `captureArea()`.
5. It removes incorrect language codes from the settings.
6. It calls `recognizeText()`.
7. If `auto-copy` is on and words are found, it copies all the text.
8. It shows the result.

If `show-results-in-overlay` is off, the overlay closes before the capture. A notification then shows the result.

### 6.1 Cancellation

The function `_cancelCurrentJob()` cancels the `Gio.Cancellable` and stops the Tesseract process. After each long operation, `_isCurrentJob()` makes sure that the job is still current. The extension ignores the result of an old job.

## 7. Screen capture

The function `captureArea()` uses `Shell.Screenshot.screenshot_area()`. It captures only the selected area and writes the PNG data to memory.

The overlay must not be in the image. Thus, the extension sets the overlay opacity to 0. It does not hide the overlay, because that releases the input and the keyboard focus.

The overlay becomes visible again when the capture reads the pixels.

## 8. Text recognition

The function `recognizeText()` starts this command:

```sh
tesseract stdin stdout -l <languages> --psm 11 tsv
```

The option `--psm 11` tells Tesseract to find sparse text. The variable `OMP_THREAD_LIMIT=1` limits Tesseract to one thread.

The function sends the PNG data to Tesseract and waits for the output. It does not stop GNOME Shell while it waits. If Tesseract fails, the function throws an error.

The function `_parseTsv()` reads the output:

1. It gets the image width and height from the page row.
2. It reads each word row.
3. It ignores empty words and words with a confidence of less than 30.
4. It calculates each word position as a fraction of the image size.
5. It puts the words into lines.

The result is a list of lines. Each word has the values `text`, `x`, `y`, `width`, and `height`. The copied text does not keep columns or indentation.

## 9. Coordinate systems

| System | Use |
| --- | --- |
| Stage | Pointer events and screen capture |
| Overlay (stage position minus overlay origin) | Selection frame, highlights, and toolbars |
| Image fraction (0 to 1) | Word positions from OCR |

Image fractions keep the highlights independent of the monitor scale. Tests with multiple monitors and different scales are still necessary.

## 10. Settings

| Key | Default | Function |
| --- | --- | --- |
| `snaptext-shortcut` | `<Super><Shift>t` | Opens or closes the overlay |
| `ocr-languages` | `['eng']` | Sets the Tesseract language codes |
| `auto-copy` | `true` | Copies all text immediately after OCR |
| `overlay-opacity` | `42` | Sets the darkness of the overlay (10 to 80) |
| `highlight-text` | `true` | Shows highlights on selected words |
| `show-results-in-overlay` | `true` | Shows the result in the overlay |

SnapText has no preferences window. Use `gsettings` to change these values.

**CAUTION:** Do not set `auto-copy` and `show-results-in-overlay` to off at the same time. If you do, you cannot get the recognized text.

## 11. Data security

Images and text stay on your computer. The extension keeps the PNG data in memory only for the current job. It does not write screenshot files or a history.

Other software, for example a clipboard manager, can read the text on the clipboard.

## 12. Errors

| Error | Result |
| --- | --- |
| The shortcut key is not in the schema | The extension does not start |
| The overlay cannot open | The overlay closes, and a notification shows |
| Capture or OCR fails | The overlay closes, the journal records the error, and a notification shows |
