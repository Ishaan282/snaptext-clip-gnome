import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {captureArea} from './capture/screenshot.js';
import {copyText} from './services/clipboard.js';
import {recognizeText} from './services/ocr.js';
import {linesToText, SelectionOverlay} from './ui/selection.js';

const KEYBINDING_NAME = 'snaptext-shortcut';
const OCR_TIMEOUT_SECONDS = 30;

// Every key used by the extension. Reading a key that is missing from the
// compiled schema aborts the whole Shell, so they are checked up front.
const REQUIRED_KEYS = [
    KEYBINDING_NAME, 'ocr-languages', 'auto-copy', 'overlay-opacity',
    'highlight-text', 'show-results-in-overlay', 'highlight-color',
    'show-indicator', 'show-notifications', 'join-lines', 'low-contrast',
];

export default class SnapTextExtension extends Extension {
    enable() {
        try {
            this._start();
        } catch (error) {
            // Undo whatever was set up; the Shell reports the rethrown error.
            this.disable();
            throw error;
        }
    }

    _start() {
        this._disabled = false;
        this._overlay = null;
        this._currentJob = null;

        const settings = this.getSettings();
        const missing = REQUIRED_KEYS.filter(key => !settings.settings_schema.has_key(key));
        if (missing.length > 0)
            throw new Error(`Outdated settings schema (missing: ${missing.join(', ')}). Run install.sh again.`);
        this._settings = settings;

        this._addIndicator();

        const action = Main.wm.addKeybinding(
            KEYBINDING_NAME,
            this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL,
            () => this._toggleOverlay());
        this._hasKeybinding = action !== Meta.KeyBindingAction.NONE;
        if (!this._hasKeybinding)
            console.warn('SnapText: could not register the shortcut; the panel menu still works.');
    }

    disable() {
        this._disabled = true;
        if (this._hasKeybinding)
            Main.wm.removeKeybinding(KEYBINDING_NAME);
        this._hasKeybinding = false;
        this._indicator?.destroy();
        this._indicator = null;
        this._overlay?.close();
        this._overlay = null;
        this._cancelCurrentJob();
        this._settings = null;
    }

    _addIndicator() {
        this._indicator = new PanelMenu.Button(0.0, 'SnapText', false);
        const icon = this.dir.resolve_relative_path('icons/snaptext-symbolic.svg');
        this._indicator.add_child(new St.Icon({
            gicon: new Gio.FileIcon({file: icon}),
            style_class: 'system-status-icon',
        }));

        const selectItem = new PopupMenu.PopupMenuItem('Select text');
        selectItem.connect('activate', () => {
            // Release the menu's input grab before the overlay takes its own.
            this._indicator.menu.close();
            this._toggleOverlay();
        });
        this._indicator.menu.addMenuItem(selectItem);
        this._indicator.menu.addAction('Settings', () => this.openPreferences());

        this._settings.bind('show-indicator', this._indicator, 'visible',
            Gio.SettingsBindFlags.GET);
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, 'left');
    }

    _confirm(title) {
        if (this._settings?.get_boolean('show-notifications'))
            Main.notify(title);
    }

    _copy(lines) {
        copyText(linesToText(lines, this._settings.get_boolean('join-lines') ? ' ' : '\n'));
    }

    _toggleOverlay() {
        if (this._overlay) {
            this._overlay.close();
            this._overlay = null;
            return;
        }

        this._cancelCurrentJob();
        const overlay = new SelectionOverlay(this._settings, {
            onSelection: region => this._extractText(region, overlay),
            onReset: () => this._cancelCurrentJob(),
            onCopy: lines => {
                this._copy(lines);
                overlay.close();
                this._confirm('Text copied to clipboard');
            },
            onClose: () => {
                if (this._overlay === overlay)
                    this._overlay = null;
                this._cancelCurrentJob();
            },
        });
        this._overlay = overlay;
        try {
            overlay.open();
        } catch (error) {
            console.error('SnapText: could not open the overlay:', error);
            overlay.close();
            Main.notify('SnapText could not open selection', error.message);
        }
    }

    async _extractText(region, overlay) {
        this._cancelCurrentJob();
        const showResults = this._settings.get_boolean('show-results-in-overlay');
        if (!showResults)
            overlay.close();

        const job = {
            cancellable: new Gio.Cancellable(),
            process: null,
            timedOut: false,
        };
        this._currentJob = job;
        let imageBytes = null;
        let timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, OCR_TIMEOUT_SECONDS, () => {
            timeoutId = 0;
            job.timedOut = true;
            job.cancellable.cancel();
            job.process?.force_exit();
            return GLib.SOURCE_REMOVE;
        });

        try {
            if (showResults)
                overlay.setCapturing(true);
            imageBytes = await captureArea(region, () => overlay.setCapturing(false));
            job.cancellable.set_error_if_cancelled();
            if (!this._isCurrentJob(job))
                return;

            const languages = this._settings.get_strv('ocr-languages')
                .filter(language => /^[a-zA-Z0-9_]+$/.test(language));
            const lines = await recognizeText(
                imageBytes,
                {
                    languages,
                    lowContrast: this._settings.get_boolean('low-contrast'),
                    cancellable: job.cancellable,
                    onProcess: process => job.process = process,
                });
            imageBytes = null;

            if (!this._isCurrentJob(job))
                return;

            if (lines.length > 0 && this._settings.get_boolean('auto-copy'))
                this._copy(lines);

            if (showResults)
                overlay.showResult(lines);
            else if (lines.length === 0)
                Main.notify('No text found');
            else if (this._settings.get_boolean('auto-copy'))
                this._confirm('Text copied to clipboard');
            else
                Main.notify('Text recognized; automatic copying is disabled');
        } catch (error) {
            // A cancelled job was replaced or closed by the user: nothing to report.
            if (!this._disabled && this._currentJob === job) {
                overlay.close();
                console.error('SnapText: text extraction failed:', error);
                Main.notify('Text extraction failed', job.timedOut
                    ? 'Recognition took too long. Try a smaller area.'
                    : error.message);
            }
        } finally {
            if (timeoutId)
                GLib.source_remove(timeoutId);
            imageBytes = null;
            job.process = null;
            if (this._currentJob === job)
                this._currentJob = null;
        }
    }

    _cancelCurrentJob() {
        const job = this._currentJob;
        if (!job)
            return;

        this._currentJob = null;
        job.cancellable.cancel();
        job.process?.force_exit();
    }

    _isCurrentJob(job) {
        return !this._disabled && this._currentJob === job && !job.cancellable.is_cancelled();
    }
}