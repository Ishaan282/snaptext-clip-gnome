import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const SHORTCUT_KEY = 'snaptext-shortcut';

export default class SnapTextPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(620, 760);

        const page = new Adw.PreferencesPage();
        window.add(page);

        const general = addGroup(page, 'General');
        general.add(shortcutRow(window, settings));
        addSwitch(general, settings, 'show-indicator', 'Show panel icon',
            'When hidden, use the shortcut; settings stay available in the Extensions app');
        addSwitch(general, settings, 'show-notifications', 'Show confirmations',
            'Errors are always shown');

        const copying = addGroup(page, 'Copying');
        addSwitch(copying, settings, 'auto-copy', 'Copy immediately',
            'Copy all text as soon as it is recognized');
        addSwitch(copying, settings, 'join-lines', 'Join lines',
            'Copy as one line, without line breaks');

        const appearance = addGroup(page, 'Overlay');
        addSwitch(appearance, settings, 'show-results-in-overlay', 'Show results on screen',
            'When off, SnapText closes after the selection and only copies the text');
        addSwitch(appearance, settings, 'highlight-text', 'Highlight recognized text');
        appearance.add(colorRow(settings));
        appearance.add(opacityRow(settings));

        const recognition = addGroup(page, 'Recognition');
        addSwitch(recognition, settings, 'low-contrast', 'Low-contrast mode',
            'Finds more faint or dimmed text, but can misread clear text');
        const languages = addGroup(page, 'Languages',
            'Add more with: sudo dnf install tesseract-langpack-<code>');
        fillLanguages(languages, settings).catch(error => {
            console.error('SnapText: could not list languages:', error);
            languages.add(new Adw.ActionRow({
                title: 'Tesseract is not available',
                subtitle: 'Run: sudo dnf install tesseract tesseract-langpack-eng',
            }));
        });
    }
}

function addGroup(page, title, description = null) {
    const group = new Adw.PreferencesGroup({
        title,
        description: description ? GLib.markup_escape_text(description, -1) : null,
    });
    page.add(group);
    return group;
}

function addSwitch(group, settings, key, title, subtitle = '') {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    group.add(row);
}

function shortcutRow(window, settings) {
    const row = new Adw.ActionRow({
        title: 'Shortcut',
        subtitle: 'Click to change',
        activatable: true,
    });
    const label = new Adw.ShortcutLabel({
        disabled_text: 'Disabled',
        valign: Gtk.Align.CENTER,
    });
    const update = () => {
        label.accelerator = settings.get_strv(SHORTCUT_KEY)[0] ?? '';
    };
    settings.connect(`changed::${SHORTCUT_KEY}`, update);
    update();
    row.add_suffix(label);
    row.connect('activated', () => captureShortcut(window, settings));
    return row;
}

function captureShortcut(window, settings) {
    const dialog = new Adw.AlertDialog({
        heading: 'Press the new shortcut',
        body: 'Esc cancels, Backspace disables the shortcut.\n' +
            'If nothing happens, another shortcut already uses those keys.',
    });
    dialog.add_response('cancel', 'Cancel');
    dialog.add_response('reset', 'Reset to default');
    dialog.connect('response', (_dialog, response) => {
        if (response === 'reset')
            settings.reset(SHORTCUT_KEY);
    });

    const controller = new Gtk.EventControllerKey({
        propagation_phase: Gtk.PropagationPhase.CAPTURE,
    });
    controller.connect('key-pressed', (_controller, keyval, keycode, state) => {
        const modifiers = state & Gtk.accelerator_get_default_mod_mask();
        if (!modifiers && keyval === Gdk.KEY_Escape) {
            dialog.close();
            return Gdk.EVENT_STOP;
        }
        if (!modifiers && keyval === Gdk.KEY_BackSpace) {
            settings.set_strv(SHORTCUT_KEY, []);
            dialog.close();
            return Gdk.EVENT_STOP;
        }

        // Use the unshifted key: Shift+1 must be stored as <Shift>1, not "!".
        const [found, plainKey] = window.get_display().translate_key(
            keycode, 0, controller.get_group());
        const key = found ? plainKey : Gdk.keyval_to_lower(keyval);
        const usable = modifiers & ~Gdk.ModifierType.SHIFT_MASK ||
            (key >= Gdk.KEY_F1 && key <= Gdk.KEY_F35) || key === Gdk.KEY_Print;
        // Without a real modifier, leave Tab, Enter, etc. to the dialog.
        if (!usable)
            return Gdk.EVENT_PROPAGATE;
        if (Gtk.accelerator_valid(key, modifiers)) {
            settings.set_strv(SHORTCUT_KEY, [Gtk.accelerator_name(key, modifiers)]);
            dialog.close();
        }
        return Gdk.EVENT_STOP;
    });
    dialog.add_controller(controller);
    dialog.present(window);
}

function colorRow(settings) {
    const row = new Adw.ActionRow({title: 'Highlight color'});
    const button = new Gtk.ColorDialogButton({
        dialog: new Gtk.ColorDialog({with_alpha: false}),
        valign: Gtk.Align.CENTER,
    });
    const color = new Gdk.RGBA();
    if (color.parse(settings.get_string('highlight-color')))
        button.rgba = color;
    button.connect('notify::rgba', () => {
        const {red, green, blue} = button.rgba;
        const hex = [red, green, blue]
            .map(value => Math.round(value * 255).toString(16).padStart(2, '0'))
            .join('');
        settings.set_string('highlight-color', `#${hex}`);
    });
    row.add_suffix(button);
    row.activatable_widget = button;
    return row;
}

function opacityRow(settings) {
    const row = new Adw.SpinRow({
        title: 'Background dimming',
        subtitle: 'Percent',
        adjustment: new Gtk.Adjustment({lower: 10, upper: 80, step_increment: 5}),
    });
    row.value = settings.get_uint('overlay-opacity');
    row.connect('notify::value', () => settings.set_uint('overlay-opacity', row.value));
    return row;
}

async function fillLanguages(group, settings) {
    const process = Gio.Subprocess.new(['tesseract', '--list-langs'],
        Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
    const output = await new Promise((resolve, reject) => {
        process.communicate_utf8_async(null, null, (source, result) => {
            try {
                resolve(source.communicate_utf8_finish(result)[1]);
            } catch (error) {
                reject(error);
            }
        });
    });

    // The first line is a heading; "osd" detects orientation, it is no language.
    const installed = output.split('\n').slice(1)
        .map(line => line.trim())
        .filter(line => /^[a-zA-Z0-9_]+$/.test(line) && line !== 'osd');
    if (installed.length === 0)
        throw new Error('No Tesseract languages are installed.');

    for (const language of installed) {
        const row = new Adw.SwitchRow({
            title: language,
            active: settings.get_strv('ocr-languages').includes(language),
        });
        row.connect('notify::active', () => {
            const others = settings.get_strv('ocr-languages').filter(item => item !== language);
            if (!row.active && others.length === 0)
                row.active = true; // At least one language is required.
            else
                settings.set_strv('ocr-languages', row.active ? [...others, language] : others);
        });
        group.add(row);
    }
}
