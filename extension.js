import Gio from 'gi://Gio';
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
import {SelectionOverlay} from './ui/selection.js';

const KEYBINDING_NAME = 'snaptext-shortcut';

export default class SnapTextExtension extends Extension {
    enable() {
        this.loadStylesheet();
        this._settings = this.getSettings();
        this._overlay = null;
        this._currentJob = null;
        this._disabled = false;
        this._indicator = new PanelMenu.Button(0.0, 'SnapText', false);
        this._indicator.add_child(new St.Icon({
            icon_name: 'selection-mode-symbolic',
            style_class: 'system-status-icon',
        }));
        const selectItem = new PopupMenu.PopupMenuItem('Select text');
        selectItem.connect('activate', () => this._toggleOverlay());
        this._indicator.menu.addMenuItem(selectItem);
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, 'left');

        Main.wm.addKeybinding(
            KEYBINDING_NAME,
            this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL,
            () => this._toggleOverlay());
    }

    disable() {
        this._disabled = true;
        Main.wm.removeKeybinding(KEYBINDING_NAME);
        this._indicator?.destroy();
        this._indicator = null;
        this._overlay?.close();
        this._overlay = null;
        this._cancelCurrentJob();
        this._settings = null;
        this.unloadStylesheet();
    }

    _toggleOverlay() {
        if (this._overlay) {
            this._overlay.close();
            this._overlay = null;
            return;
        }

        this._cancelCurrentJob();
        const overlay = new SelectionOverlay(
            this._settings,
            region => this._extractText(region),
            () => {
                if (this._overlay === overlay)
                    this._overlay = null;
            });
        this._overlay = overlay;
        try {
            overlay.open();
        } catch (error) {
            overlay.close();
            Main.notify('SnapText could not open selection', error.message);
        }
    }

    async _extractText(region) {
        const job = {
            cancellable: new Gio.Cancellable(),
            process: null,
        };
        this._currentJob = job;
        let imageBytes = null;

        try {
            imageBytes = await captureArea(region);
            if (!this._isCurrentJob(job))
                return;

            const languages = this._settings.get_strv('ocr-languages')
                .filter(language => /^[a-zA-Z0-9_]+$/.test(language));
            const text = await recognizeText(
                imageBytes,
                languages,
                job.cancellable,
                process => job.process = process);
            imageBytes = null;

            if (!this._isCurrentJob(job))
                return;

            const result = text.trim();
            if (!result) {
                Main.notify('No text found');
                return;
            }

            if (this._settings.get_boolean('auto-copy')) {
                copyText(result);
                Main.notify('Text copied to clipboard');
            } else {
                Main.notify('Text recognized; automatic copying is disabled');
            }
        } catch (error) {
            if (this._isCurrentJob(job) && !job.cancellable.is_cancelled())
                Main.notify('Text extraction failed', error.message);
        } finally {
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