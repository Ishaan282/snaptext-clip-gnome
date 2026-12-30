import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const UTF8 = new TextDecoder('utf-8');
const MIN_CONFIDENCE = 30;

/**
 * Returns lines of words; word rectangles are fractions of the image size, so
 * they do not depend on the monitor scale.
 */
export async function recognizeText(imageBytes, options) {
    const {languages, lowContrast, cancellable, onProcess} = options;
    if (!GLib.find_program_in_path('tesseract'))
        throw new Error('Tesseract is not installed. Run: sudo dnf install tesseract tesseract-langpack-eng');
    if (languages.length === 0)
        throw new Error('No language is selected. Choose one in SnapText settings.');

    const launcher = new Gio.SubprocessLauncher({
        flags: Gio.SubprocessFlags.STDIN_PIPE |
            Gio.SubprocessFlags.STDOUT_PIPE |
            Gio.SubprocessFlags.STDERR_PIPE,
    });
    // One thread keeps CPU use low and is enough for a screen region.
    launcher.setenv('OMP_THREAD_LIMIT', '1', true);
    const process = launcher.spawnv([
        'tesseract',
        'stdin',
        'stdout',
        '-l',
        languages.join('+'),
        '--psm',
        '11',
        '-c',
        `thresholding_method=${lowContrast ? 1 : 0}`,
        'tsv',
    ]);
    onProcess(process);

    const [communicated, stdout, stderr] = await _communicate(process, imageBytes, cancellable);
    if (!communicated)
        throw new Error('Tesseract did not complete its input/output operation.');
    if (!process.get_successful()) {
        const message = stderr ? UTF8.decode(stderr.get_data()).trim() : '';
        const language = message.match(/Failed loading language '([^']+)'/)?.[1];
        if (language)
            throw new Error(`Language "${language}" is not installed. Run: sudo dnf install tesseract-langpack-${language}`);
        throw new Error(message || 'Tesseract exited unsuccessfully.');
    }

    return _parseTsv(UTF8.decode(stdout.get_data()));
}

function _parseTsv(tsv) {
    const lines = new Map();
    let imageWidth = 1;
    let imageHeight = 1;

    for (const row of tsv.split('\n').slice(1)) {
        const columns = row.split('\t');
        if (columns.length < 12)
            continue;
        const [level, , block, paragraph, line, , x, y, width, height, confidence] = columns.map(Number);
        if (level === 1) {
            imageWidth = width;
            imageHeight = height;
            continue;
        }
        const text = columns[11].trim();
        if (level !== 5 || !text || confidence < MIN_CONFIDENCE)
            continue;

        const key = `${block}.${paragraph}.${line}`;
        if (!lines.has(key))
            lines.set(key, []);
        lines.get(key).push({
            text,
            x: x / imageWidth,
            y: y / imageHeight,
            width: width / imageWidth,
            height: height / imageHeight,
        });
    }
    return [...lines.values()];
}

function _communicate(process, inputBytes, cancellable) {
    return new Promise((resolve, reject) => {
        process.communicate_async(inputBytes, cancellable, (source, result) => {
            try {
                resolve(source.communicate_finish(result));
            } catch (error) {
                reject(error);
            }
        });
    });
}