# How SnapText works

SnapText lets you copy text you can see on screen but can't normally select, such as text in an image or a video.

## What happens when you use it

1. **You press `Super` + `Shift` + `T`.** The screen dims.
2. **You drag a box** around the text.
3. **SnapText takes a picture** of only that box.
4. **A text reader called Tesseract reads the picture.** It runs on your computer.
5. **The text is copied.** You can paste it anywhere.
6. **The words are highlighted** on screen. To copy only some of them, drag across those words and press `Ctrl` + `C`.

Press `Esc` or right-click to close it at any time. You can also start from the SnapText icon in the top bar. If reading takes more than 30 seconds, SnapText gives up and asks you to try a smaller area.

## The parts

| Part | What it does | File |
| --- | --- | --- |
| Manager | Listens for the shortcut and tells the other parts what to do | `extension.js` |
| Screen overlay | Dims the screen and lets you pick an area and words | `ui/selection.js` |
| Camera | Takes the picture of your box | `capture/screenshot.js` |
| Reader | Sends the picture to Tesseract and collects the words | `services/ocr.js` |
| Clipboard | Holds the copied text so you can paste it | `services/clipboard.js` |
| Settings window | Lets you change how SnapText behaves | `prefs.js` |
| Installer | Tests SnapText in a hidden session, then installs it | `install.sh` |

## Good to know

- Your pictures and text are not sent anywhere, and SnapText saves no screenshots.
- It can misread words, so check anything important after you paste it.
- Columns and indentation are not kept.
- Copying happens automatically, so it replaces whatever you had copied before. You can turn off **Copy immediately** in Settings.
- In Settings you can also change the shortcut, languages, colors and more.
- For faint text, try **Low-contrast mode** in Settings.

For the technical details, see [architecture.md](architecture.md).
