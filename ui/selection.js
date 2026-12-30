import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const MIN_SELECTION_SIZE = 2;

export class SelectionOverlay {
    constructor(settings, onSelection, onClose) {
        this._settings = settings;
        this._onSelection = onSelection;
        this._onClose = onClose;
        this._signals = [];
        this._grab = null;
        this._dragStart = null;
        this._selection = null;
        this._closed = false;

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

        this._handles = Array.from({length: 4}, () => {
            const actor = new St.Widget({
                style_class: 'snaptext-selection-handle',
                visible: false,
            });
            this._root.add_child(actor);
            return actor;
        });

        this._toolbar = new St.BoxLayout({
            style_class: 'snaptext-toolbar',
        });
        this._hint = new St.Label({
            style_class: 'snaptext-hint',
            text: 'Drag to select · Esc or right-click to cancel',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._toolbar.add_child(this._hint);
        this._closeButton = new St.Button({
            style_class: 'snaptext-close-button',
            can_focus: true,
            accessible_name: 'Close selection overlay',
            child: new St.Icon({
                icon_name: 'window-close-symbolic',
                style_class: 'snaptext-close-icon',
            }),
        });
        this._toolbar.add_child(this._closeButton);
        this._root.add_child(this._toolbar);

        this._connect(this._root, 'button-press-event', this._onButtonPress.bind(this));
        this._connect(this._root, 'motion-event', this._onMotion.bind(this));
        this._connect(this._root, 'button-release-event', this._onButtonRelease.bind(this));
        this._connect(this._closeButton, 'clicked', () => this.close());
        this._connect(global.stage, 'captured-event', this._onCapturedEvent.bind(this));
        this._connect(this._settings, 'changed::overlay-opacity', this._updateOpacity.bind(this));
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
            const [, toolbarWidth] = this._toolbar.get_preferred_width(-1);
            this._toolbar.set_position(
                Math.max(12, Math.round((right - left - toolbarWidth) / 2)),
                20);

            this._grab = Main.pushModal(this._root, {actionMode: Shell.ActionMode.NORMAL});
            if (!this._grab)
                throw new Error('SnapText could not take control of pointer and keyboard input.');

            global.stage.set_cursor_type(Clutter.CursorType.CROSSHAIR);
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
            try {
                global.stage.set_cursor_type(Clutter.CursorType.DEFAULT);
            } finally {
                if (this._monitorChangedId) {
                    Main.layoutManager.disconnect(this._monitorChangedId);
                    this._monitorChangedId = 0;
                }
                for (const [object, id] of this._signals)
                    object.disconnect(id);
                this._signals = [];

                this._root.destroy();
                this._onClose();
            }
        }
    }

    _connect(object, signal, callback) {
        this._signals.push([object, object.connect(signal, callback)]);
    }

    _updateOpacity() {
        const opacity = Math.round(this._settings.get_uint('overlay-opacity') * 2.55);
        for (const actor of this._dimActors)
            actor.opacity = opacity;
    }

    _onButtonPress(_actor, event) {
        if (this._isCloseButtonEvent(event))
            return Clutter.EVENT_STOP;

        const button = event.get_button();
        if (button === Clutter.BUTTON_SECONDARY) {
            this.close();
            return Clutter.EVENT_STOP;
        }
        if (button !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;

        this._dragStart = this._localPoint(event);
        this._selection = null;
        this._selectionFrame.hide();
        for (const handle of this._handles)
            handle.hide();
        this._hint.text = 'Drag to select · Esc or right-click to cancel';
        this._layoutSelection(null);
        return Clutter.EVENT_STOP;
    }

    _onMotion(_actor, event) {
        if (!this._dragStart)
            return Clutter.EVENT_PROPAGATE;

        this._selection = this._rectFromPoints(this._dragStart, this._localPoint(event));
        this._layoutSelection(this._selection);
        return Clutter.EVENT_STOP;
    }

    _onButtonRelease(_actor, event) {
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
        this.close();
        this._onSelection(region);
        return Clutter.EVENT_STOP;
    }

    _onCapturedEvent(_actor, event) {
        if (event.type() === Clutter.EventType.KEY_PRESS &&
            event.get_key_symbol() === Clutter.KEY_Escape) {
            this.close();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _isCloseButtonEvent(event) {
        let source = event.get_source();
        while (source) {
            if (source === this._closeButton)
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
            return;
        }

        this._setRect(this._dimActors[0], 0, 0, width, y);
        this._setRect(this._dimActors[1], 0, bottom, width, height - bottom);
        this._setRect(this._dimActors[2], 0, y, x, selection.height);
        this._setRect(this._dimActors[3], right, y, width - right, selection.height);

        this._selectionFrame.set_position(x, y);
        this._selectionFrame.set_size(selection.width, selection.height);
        this._selectionFrame.show();

        const points = [
            [x, y],
            [right, y],
            [x, bottom],
            [right, bottom],
        ];
        for (let index = 0; index < this._handles.length; index++) {
            const [handleX, handleY] = points[index];
            this._handles[index].set_position(handleX - 4, handleY - 4);
            this._handles[index].show();
        }
    }

    _setRect(actor, x, y, width, height) {
        actor.set_position(x, y);
        actor.set_size(Math.max(0, width), Math.max(0, height));
    }
}