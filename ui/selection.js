import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const MIN_SELECTION_SIZE = 2;
const HANDLE_LENGTH = 28;
const HANDLE_THICKNESS = 4;
const HIGHLIGHT_PADDING = 3;
const SELECT_HINT = 'Drag to select · Esc or right-click to cancel';

const DEFAULT_COLOR = '#0078d7';

export function linesToText(lines, separator = '\n') {
    return lines.map(words => words.map(word => word.text).join(' ')).join(separator);
}

export class SelectionOverlay {
    constructor(settings, callbacks) {
        this._settings = settings;
        this._callbacks = callbacks;
        this._signals = [];
        this._grab = null;
        this._dragStart = null;
        this._selection = null;
        this._closed = false;
        this._words = [];
        this._highlights = [];
        this._range = null;
        this._textAnchor = null;

        this._root = new St.Widget({
            name: 'snaptext-selection-overlay',
            reactive: true,
            can_focus: true,
            track_hover: true,
        });

        this._dimActors = Array.from({length: 4}, () => {
            const actor = new St.Widget({style_class: 'snaptext-dim'});
            this._root.add_child(actor);
            return actor;
        });

        this._selectionFrame = new St.Widget({
            style_class: 'snaptext-selection-frame',
            visible: false,
        });
        this._root.add_child(this._selectionFrame);

        // Four L-shaped corners (two bars each) plus the top and bottom middles.
        this._handles = Array.from({length: 10}, () => {
            const actor = new St.Widget({
                style_class: 'snaptext-selection-handle',
                visible: false,
            });
            this._root.add_child(actor);
            return actor;
        });

        this._toolbar = new St.BoxLayout({style_class: 'snaptext-toolbar', reactive: true});
        this._backButton = this._addButton(this._toolbar, 'go-previous-symbolic', 'Select another area',
            () => this._reset());
        this._copyAllButton = this._addButton(this._toolbar, 'edit-copy-symbolic', 'Copy all text',
            () => this._copy(this._words), 'Copy all text');
        this._hint = new St.Label({
            style_class: 'snaptext-hint',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._toolbar.add_child(this._hint);
        this._closeButton = this._addButton(this._toolbar, 'window-close-symbolic', 'Close',
            () => this.close());
        this._root.add_child(this._toolbar);

        this._floating = new St.BoxLayout({
            style_class: 'snaptext-toolbar',
            reactive: true,
            visible: false,
        });
        this._addButton(this._floating, 'edit-copy-symbolic', 'Copy selected text',
            () => this._copySelected());
        this._root.add_child(this._floating);

        this._connect(this._root, 'button-press-event', this._onButtonPress.bind(this));
        this._connect(this._root, 'motion-event', this._onMotion.bind(this));
        this._connect(this._root, 'button-release-event', this._onButtonRelease.bind(this));
        this._connect(this._root, 'key-press-event', this._onKeyPress.bind(this));
        this._connect(this._settings, 'changed::overlay-opacity', this._updateOpacity.bind(this));
        // The hot corner can open the overview on top of the overlay.
        this._connect(Main.overview, 'showing', () => this.close());
        this._monitorChangedId = Main.layoutManager.connect('monitors-changed', () => this.close());
    }

    open() {
        try {
            const monitors = Main.layoutManager.monitors;
            if (monitors.length === 0)
                throw new Error('SnapText could not find a display.');

            const left = Math.min(...monitors.map(monitor => monitor.x));
            const top = Math.min(...monitors.map(monitor => monitor.y));
            const right = Math.max(...monitors.map(monitor => monitor.x + monitor.width));
            const bottom = Math.max(...monitors.map(monitor => monitor.y + monitor.height));
            this._origin = {x: left, y: top};
            this._root.set_position(left, top);
            this._root.set_size(right - left, bottom - top);
            this._updateOpacity();
            this._layoutSelection(null);
            Main.uiGroup.add_child(this._root);
            this._setToolbar(SELECT_HINT, false);

            this._grab = Main.pushModal(this._root, {actionMode: Shell.ActionMode.NORMAL});
            if (!this._grab)
                throw new Error('SnapText could not take control of pointer and keyboard input.');

            this._root.set_cursor_type(Clutter.CursorType.CROSSHAIR);
            this._root.grab_key_focus();
        } catch (error) {
            this.close();
            throw error;
        }
    }

    close() {
        if (this._closed)
            return;
        this._closed = true;

        try {
            if (this._grab) {
                Main.popModal(this._grab);
                this._grab = null;
            }
        } finally {
            if (this._monitorChangedId) {
                Main.layoutManager.disconnect(this._monitorChangedId);
                this._monitorChangedId = 0;
            }
            for (const [object, id] of this._signals)
                object.disconnect(id);
            this._signals = [];

            this._root.destroy();
            this._callbacks.onClose();
        }
    }

    // Opacity rather than hide(), which would drop the input grab and focus.
    setCapturing(capturing) {
        if (!this._closed)
            this._root.opacity = capturing ? 0 : 255;
    }

    showResult(lines) {
        if (this._closed || !this._selection)
            return;

        const {x, y, width, height} = this._selection;
        this._words = lines.flatMap((words, line) => words.map(word => ({
            text: word.text,
            line,
            x: x + word.x * width,
            y: y + word.y * height,
            width: word.width * width,
            height: word.height * height,
        })));
        if (this._words.length === 0) {
            this._setToolbar('No text found · Drag to try again', false);
            return;
        }

        if (this._settings.get_boolean('highlight-text')) {
            const setting = this._settings.get_string('highlight-color');
            const color = /^#[0-9a-f]{6}$/i.test(setting) ? setting : DEFAULT_COLOR;
            // St's CSS parser does not support #rrggbbaa.
            const rgb = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16)).join(', ');
            this._highlights = lines.map(() => {
                const actor = new St.Widget({
                    style_class: 'snaptext-highlight',
                    style: `background-color: rgba(${rgb}, 0.35);`,
                    visible: false,
                });
                this._root.insert_child_below(actor, this._toolbar);
                return actor;
            });
        }
        this._setToolbar('', true);
        this._selectWords(0, this._words.length - 1);
    }

    _connect(object, signal, callback) {
        // The overlay holds all input, so an unexpected error must close it
        // instead of leaving the screen blocked.
        const guarded = (...args) => {
            try {
                return callback(...args);
            } catch (error) {
                console.error('SnapText: overlay error:', error);
                this.close();
                return Clutter.EVENT_STOP;
            }
        };
        this._signals.push([object, object.connect(signal, guarded)]);
    }

    _addButton(box, iconName, accessibleName, onClicked, label = null) {
        const content = new St.BoxLayout({style_class: 'snaptext-button-content'});
        content.add_child(new St.Icon({icon_name: iconName, style_class: 'snaptext-icon'}));
        if (label)
            content.add_child(new St.Label({text: label, y_align: Clutter.ActorAlign.CENTER}));
        const button = new St.Button({
            style_class: 'snaptext-button',
            can_focus: true,
            accessible_name: accessibleName,
            child: content,
        });
        this._connect(button, 'clicked', onClicked);
        box.add_child(button);
        return button;
    }

    _setToolbar(hint, hasResult) {
        this._hint.text = hint;
        this._hint.visible = hint !== '';
        this._backButton.visible = hasResult;
        this._copyAllButton.visible = hasResult;

        const monitor = Main.layoutManager.currentMonitor ?? Main.layoutManager.primaryMonitor;
        const [, width] = this._toolbar.get_preferred_width(-1);
        this._toolbar.set_position(
            Math.round(monitor.x - this._origin.x + (monitor.width - width) / 2),
            monitor.y - this._origin.y + 20);
    }

    _clearResult() {
        for (const actor of this._highlights)
            actor.destroy();
        this._highlights = [];
        this._words = [];
        this._range = null;
        this._textAnchor = null;
        this._floating.hide();
    }

    _reset() {
        this._callbacks.onReset();
        this._clearResult();
        this._selection = null;
        this._layoutSelection(null);
        this._setToolbar(SELECT_HINT, false);
        this._root.grab_key_focus();
    }

    _selectWords(from, to) {
        this._range = [Math.min(from, to), Math.max(from, to)];
        const selected = this._words.slice(this._range[0], this._range[1] + 1);

        this._highlights.forEach((actor, line) => {
            const words = selected.filter(word => word.line === line);
            actor.visible = words.length > 0;
            if (!actor.visible)
                return;
            const left = Math.min(...words.map(word => word.x));
            const top = Math.min(...words.map(word => word.y));
            const right = Math.max(...words.map(word => word.x + word.width));
            const bottom = Math.max(...words.map(word => word.y + word.height));
            this._setRect(actor,
                Math.round(left) - HIGHLIGHT_PADDING, Math.round(top) - HIGHLIGHT_PADDING,
                Math.round(right - left) + 2 * HIGHLIGHT_PADDING,
                Math.round(bottom - top) + 2 * HIGHLIGHT_PADDING);
        });

        // Below the last selected word, kept inside the overlay.
        const last = selected.at(-1);
        const [, width] = this._floating.get_preferred_width(-1);
        const [, height] = this._floating.get_preferred_height(-1);
        this._floating.set_position(
            Math.round(Math.max(0, Math.min(this._root.width - width, last.x + last.width))),
            Math.round(Math.max(0, Math.min(this._root.height - height, last.y + last.height + 8))));
        this._floating.show();
    }

    _copySelected() {
        if (this._range)
            this._copy(this._words.slice(this._range[0], this._range[1] + 1));
    }

    _copy(words) {
        if (words.length === 0)
            return;
        const lines = Map.groupBy(words, word => word.line);
        this._callbacks.onCopy([...lines.values()]);
    }

    // Index of the word nearest to the point, or -1 beyond maxDistance.
    _wordAt({x, y}, maxDistance = Infinity) {
        let nearest = -1;
        let nearestDistance = maxDistance;
        this._words.forEach((word, index) => {
            const dx = Math.max(word.x - x, 0, x - word.x - word.width);
            const dy = Math.max(word.y - y, 0, y - word.y - word.height);
            const distance = Math.hypot(dx, dy);
            if (distance <= nearestDistance) {
                nearest = index;
                nearestDistance = distance;
            }
        });
        return nearest;
    }

    _updateOpacity() {
        const opacity = Math.round(this._settings.get_uint('overlay-opacity') * 2.55);
        for (const actor of this._dimActors)
            actor.opacity = opacity;
    }

    _onButtonPress(_actor, event) {
        if (this._isToolbarEvent(event))
            return Clutter.EVENT_PROPAGATE;

        const button = event.get_button();
        if (button === Clutter.BUTTON_SECONDARY) {
            this.close();
            return Clutter.EVENT_STOP;
        }
        if (button !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;

        const point = this._localPoint(event);
        const word = this._wordAt(point, 6);
        if (word >= 0) {
            this._textAnchor = word;
            this._selectWords(word, word);
            return Clutter.EVENT_STOP;
        }

        this._reset();
        this._dragStart = point;
        return Clutter.EVENT_STOP;
    }

    _onMotion(_actor, event) {
        if (this._textAnchor !== null) {
            this._selectWords(this._textAnchor, this._wordAt(this._localPoint(event)));
            return Clutter.EVENT_STOP;
        }
        if (!this._dragStart)
            return Clutter.EVENT_PROPAGATE;

        this._selection = this._rectFromPoints(this._dragStart, this._localPoint(event));
        this._layoutSelection(this._selection);
        return Clutter.EVENT_STOP;
    }

    _onButtonRelease(_actor, event) {
        if (this._textAnchor !== null && event.get_button() === Clutter.BUTTON_PRIMARY) {
            this._textAnchor = null;
            return Clutter.EVENT_STOP;
        }
        if (!this._dragStart || event.get_button() !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;

        this._selection = this._rectFromPoints(this._dragStart, this._localPoint(event));
        this._dragStart = null;
        if (this._selection.width < MIN_SELECTION_SIZE || this._selection.height < MIN_SELECTION_SIZE) {
            this._selection = null;
            this._layoutSelection(null);
            return Clutter.EVENT_STOP;
        }

        this._layoutSelection(this._selection);
        const region = {
            x: this._origin.x + this._selection.x,
            y: this._origin.y + this._selection.y,
            width: this._selection.width,
            height: this._selection.height,
        };
        this._setToolbar('Reading text…', false);
        this._callbacks.onSelection(region);
        return Clutter.EVENT_STOP;
    }

    _onKeyPress(_actor, event) {
        if (event.get_key_symbol() === Clutter.KEY_Escape) {
            this.close();
            return Clutter.EVENT_STOP;
        }
        if (this._words.length > 0 && event.get_state() & Clutter.ModifierType.CONTROL_MASK) {
            switch (event.get_key_symbol()) {
            case Clutter.KEY_c:
            case Clutter.KEY_C:
                this._copySelected();
                return Clutter.EVENT_STOP;
            case Clutter.KEY_a:
            case Clutter.KEY_A:
                this._selectWords(0, this._words.length - 1);
                return Clutter.EVENT_STOP;
            }
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _isToolbarEvent(event) {
        let source = global.stage.get_event_actor(event);
        while (source) {
            if (source === this._toolbar || source === this._floating)
                return true;
            source = source.get_parent();
        }
        return false;
    }

    _localPoint(event) {
        const [stageX, stageY] = event.get_coords();
        return {
            x: Math.max(0, Math.min(this._root.width, stageX - this._origin.x)),
            y: Math.max(0, Math.min(this._root.height, stageY - this._origin.y)),
        };
    }

    _rectFromPoints(start, end) {
        const x = Math.floor(Math.min(start.x, end.x));
        const y = Math.floor(Math.min(start.y, end.y));
        const right = Math.ceil(Math.max(start.x, end.x));
        const bottom = Math.ceil(Math.max(start.y, end.y));
        return {
            x,
            y,
            width: right - x,
            height: bottom - y,
        };
    }

    _layoutSelection(selection) {
        const width = this._root.width;
        const height = this._root.height;
        const x = selection?.x ?? 0;
        const y = selection?.y ?? 0;
        const right = selection ? x + selection.width : 0;
        const bottom = selection ? y + selection.height : 0;

        if (!selection) {
            this._setRect(this._dimActors[0], 0, 0, width, height);
            for (let index = 1; index < this._dimActors.length; index++)
                this._setRect(this._dimActors[index], 0, 0, 0, 0);
            this._selectionFrame.hide();
            for (const handle of this._handles)
                handle.hide();
            return;
        }

        this._setRect(this._dimActors[0], 0, 0, width, y);
        this._setRect(this._dimActors[1], 0, bottom, width, height - bottom);
        this._setRect(this._dimActors[2], 0, y, x, selection.height);
        this._setRect(this._dimActors[3], right, y, width - right, selection.height);

        this._selectionFrame.set_position(x, y);
        this._selectionFrame.set_size(selection.width, selection.height);
        this._selectionFrame.show();

        const long = Math.min(HANDLE_LENGTH, selection.width / 2, selection.height / 2);
        const thick = HANDLE_THICKNESS;
        const middle = x + (selection.width - long) / 2;
        const bars = [
            [x - thick, y - thick, long, thick],
            [x - thick, y - thick, thick, long],
            [right + thick - long, y - thick, long, thick],
            [right, y - thick, thick, long],
            [x - thick, bottom, long, thick],
            [x - thick, bottom + thick - long, thick, long],
            [right + thick - long, bottom, long, thick],
            [right, bottom + thick - long, thick, long],
            [middle, y - thick, long, thick],
            [middle, bottom, long, thick],
        ];
        this._handles.forEach((handle, index) => {
            this._setRect(handle, ...bars[index].map(Math.round));
            handle.show();
        });
    }

    _setRect(actor, x, y, width, height) {
        actor.set_position(x, y);
        actor.set_size(Math.max(0, width), Math.max(0, height));
    }
}