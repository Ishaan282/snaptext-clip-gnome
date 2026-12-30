// Drives SnapText with virtual input inside the headless test session.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const UUID = 'snaptext@ishaan';
const TEXT = 'Hello SnapText from Fedora\nsecond line of text 12345';
const DIR = GLib.getenv('SNAPTEXT_TEST_DIR');

const sleep = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

async function waitFor(condition, timeout = 8000) {
    for (let waited = 0; waited < timeout; waited += 100) {
        if (condition())
            return true;
        await sleep(100);
    }
    return false;
}

export default class SnapTextTest extends Extension {
    enable() {
        this._results = [];
        this._run()
            .catch(error => this._check(`test run: ${error.message}\n${error.stack}`, false))
            .finally(() => GLib.file_set_contents(`${DIR}/result`, `${this._results.join('\n')}\n`));
    }

    disable() {}

    _check(name, passed) {
        this._results.push(`${passed ? 'ok  ' : 'FAIL'}  ${name}`);
    }

    async _screenshot(name) {
        const stream = Gio.File.new_for_path(`${DIR}/${name}.png`)
            .replace(null, false, Gio.FileCreateFlags.NONE, null);
        await new Shell.Screenshot().screenshot(false, stream);
        stream.close(null);
    }

    async _run() {
        const snaptext = Main.extensionManager.lookup(UUID);
        await waitFor(() => snaptext.state === 1 || snaptext.error);
        this._check(`extension starts ${snaptext.error || ''}`, snaptext.state === 1);
        if (snaptext.state !== 1)
            return;

        await waitFor(() => !Main.layoutManager._startingUp);
        Main.overview.hide();
        await waitFor(() => !Main.overview.visible);
        await sleep(500);

        const seat = global.stage.context.get_backend().get_default_seat();
        const pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        const keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        const now = () => GLib.get_monotonic_time();
        const move = async (x, y) => {
            pointer.notify_absolute_motion(now(), x, y);
            await sleep(60);
        };
        const drag = async (x1, y1, x2, y2) => {
            await move(x1, y1);
            pointer.notify_button(now(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
            await sleep(60);
            await move((x1 + x2) / 2, (y1 + y2) / 2);
            await move(x2, y2);
            pointer.notify_button(now(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
            await sleep(60);
        };
        const press = async (...keys) => {
            for (const key of keys) {
                keyboard.notify_keyval(now(), key, Clutter.KeyState.PRESSED);
                await sleep(40);
            }
            for (const key of keys.reverse()) {
                keyboard.notify_keyval(now(), key, Clutter.KeyState.RELEASED);
                await sleep(40);
            }
            await sleep(200);
        };
        const open = () => press(Clutter.KEY_Super_L, Clutter.KEY_Shift_L, Clutter.KEY_t);
        const overlay = () => snaptext.stateObj._overlay;
        const clipboard = St.Clipboard.get_default();
        const clipboardText = () => new Promise(resolve =>
            clipboard.get_text(St.ClipboardType.CLIPBOARD, (_clipboard, text) => resolve(text)));

        const label = new St.Label({
            text: TEXT,
            style: 'background-color: #fff; color: #000; font-size: 18px; padding: 20px;',
        });
        Main.uiGroup.add_child(label);
        label.set_position(200, 200);
        await sleep(300);
        const select = async () => {
            await drag(195, 195, 205 + label.width, 205 + label.height);
            await waitFor(() => overlay()?._words.length > 0);
        };

        await open();
        this._check('shortcut opens the overlay', !!overlay());
        await press(Clutter.KEY_Escape);
        this._check('Esc closes it and releases input', !overlay() && Main.modalCount === 0);

        await open();
        await select();
        this._check('text is recognized and copied', await clipboardText() === TEXT);
        const highlight = overlay()._highlights[0];
        this._check('text is highlighted', highlight?.visible &&
            highlight.get_theme_node().get_background_color().alpha > 0);
        await this._screenshot('result');
        clipboard.set_text(St.ClipboardType.CLIPBOARD, '');
        await press(Clutter.KEY_Control_L, Clutter.KEY_c);
        this._check('Ctrl+C copies and closes', await clipboardText() === TEXT && !overlay());

        const settings = snaptext.stateObj._settings;
        settings.set_boolean('join-lines', true);
        settings.set_boolean('low-contrast', true);
        await open();
        await select();
        this._check('join-lines and low-contrast settings', await clipboardText() === TEXT.replace('\n', ' '));
        overlay()?.close();
        settings.reset('join-lines');
        settings.reset('low-contrast');

        settings.set_strv('ocr-languages', ['zzz']);
        await open();
        await drag(195, 195, 400, 260);
        this._check('a recognition error closes the overlay',
            await waitFor(() => !overlay()) && Main.modalCount === 0);
        settings.reset('ocr-languages');

        const indicator = Main.panel.statusArea[UUID];
        settings.set_boolean('show-indicator', false);
        this._check('panel icon can be hidden', !indicator.visible);
        settings.reset('show-indicator');
        indicator.menu.open();
        await sleep(400);
        await this._screenshot('menu');
        indicator.menu.close();

        snaptext.stateObj.openPreferences();
        const opened = await waitFor(() => global.get_window_actors()
            .some(actor => actor.meta_window.title === 'SnapText'), 15000);
        await sleep(1500);
        await this._screenshot('settings');
        this._check('settings window opens', opened);

        Main.extensionManager.disableExtension(UUID);
        await sleep(300);
        this._check('turns off cleanly', snaptext.state === 2 && !Main.panel.statusArea[UUID]);
        Main.extensionManager.enableExtension(UUID);
        await sleep(300);
        this._check('turns on again', snaptext.state === 1);
    }
}
