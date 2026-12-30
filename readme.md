# SnapText

SnapText is a GNOME Shell extension for selecting a screen region before local OCR. It is being developed for Fedora 45 and GNOME Shell 51 as a native Clutter/St experience inspired by PowerToys Text Extractor.

## Current implementation

Phases 1 through 5 are implemented:

- GNOME Shell 51 extension metadata and a GSettings schema.
- `Super` + `Shift` + `T` activates the overlay; pressing it again closes the current session.
- A modal, fullscreen selection surface dims everything outside the rectangular selection, draws a white frame and corner handles, and uses a crosshair cursor.
- Drag in either direction to select or adjust a region. `Escape`, right-click, or the close button cancels from the overlay. Display-layout changes also close it cleanly.
- The overlay opacity and automatic-copy settings are applied. OCR currently uses the configured language codes and Tesseract's sparse-text segmentation mode.
- GNOME's `Shell.Screenshot.screenshot_area()` captures only the selected rectangle, after the overlay is removed.
- Tesseract runs asynchronously with PNG bytes piped to its standard input. Successful non-empty results are copied to the clipboard when automatic copying is enabled.
- Captured PNG bytes are held only for the current OCR request; there are no persistent screenshot files or full-screen crops.

OCR bounding boxes, selectable per-region text, an in-overlay result view, and the floating toolbar remain future phases. The recognized text is currently delivered through the clipboard rather than stored in extension history.

## Fedora installation

Install the GNOME Shell and GJS runtime plus schema compiler:

```sh
sudo dnf install gnome-shell gjs glib2 tesseract tesseract-langpack-eng
```

Install from a checkout:

```sh
EXT_DIR="$HOME/.local/share/gnome-shell/extensions/snaptext@ishaan"
mkdir -p "$EXT_DIR"
cp -r metadata.json extension.js stylesheet.css capture services ui schemas "$EXT_DIR/"
glib-compile-schemas "$EXT_DIR/schemas"
```

Log out and back in so the running Shell discovers the newly copied extension, then enable it:

```sh
gnome-extensions enable snaptext@ishaan
```

On X11, `Alt`+`F2`, then `r` restarts Shell; on Wayland, use a logout/login instead.

## Development and debugging

After source changes, copy the changed files to the installed extension directory and rerun `glib-compile-schemas` after schema edits. Inspect Shell errors with:

```sh
journalctl --user -f -o cat /usr/bin/gnome-shell
```

You can also inspect the extension state and settings with:

```sh
gnome-extensions info snaptext@ishaan
gsettings list-recursively org.gnome.shell.extensions.snaptext
```

Validate the schema from the checkout with `glib-compile-schemas --strict --dry-run schemas`. After installing changes, enable the extension and watch the Shell journal for JavaScript and runtime errors.

## GNOME API notes

This version targets GNOME Shell 51. Extension keybindings use `Main.wm.addKeybinding()` / `removeKeybinding()`, the modal overlay uses `Main.pushModal()` / `popModal()`, and cursor shapes are set through `global.stage.set_cursor_type()`. These are GNOME Shell extension APIs rather than stable cross-desktop JavaScript APIs; recheck them on Shell upgrades. Escape is handled during stage event capture so it remains available while the modal overlay owns keyboard focus. A monitor-layout change cancels the active selection so actor geometry cannot remain stale.

Capture uses `Shell.Screenshot.screenshot_area()` to write only the selected area to an in-memory PNG stream after the overlay is removed. Stage-space selection coordinates are passed directly; screenshot capture applies output scaling internally. Mixed-scale and multi-monitor coordinate behavior still needs live validation on those display setups.

## Packaging

From the project root, create an extension archive with:

```sh
gnome-extensions pack --force --out-dir=. \
  --extra-source=capture \
  --extra-source=services \
  --extra-source=ui \
  .
```

The resulting archive can be installed with `gnome-extensions install --force snaptext@ishaan.shell-extension.zip`.

## Performance validation

For this selection-only phase, verify idle behavior by leaving the extension enabled without opening the overlay and observing the Shell process with `pidstat -p "$(pgrep -n gnome-shell)" 1`. There is no polling loop, subprocess, or background OCR work. Capture and OCR latency instrumentation and repeated-use memory measurements will be added with those phases; no benchmark results are claimed here.
