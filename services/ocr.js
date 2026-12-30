import Gio from 'gi://Gio';

const UTF8 = new TextDecoder('utf-8');

export async function recognizeText(imageBytes, languages, cancellable, onProcess = () => {}) {
    if (languages.length === 0)
        throw new Error('No valid OCR languages are configured.');
    cancellable.throw_if_cancelled();

    const launcher = new Gio.SubprocessLauncher({
        flags: Gio.SubprocessFlags.STDIN_PIPE |
            Gio.SubprocessFlags.STDOUT_PIPE |
            Gio.SubprocessFlags.STDERR_PIPE,
    });
    const process = launcher.spawnv([
        'tesseract',
        'stdin',
        'stdout',
        '-l',
        languages.join('+'),
        '--psm',
        '11',
    ]);
    onProcess(process);

    const [communicated, stdout, stderr] = await _communicate(process, imageBytes, cancellable);
    if (!communicated)
        throw new Error('Tesseract did not complete its input/output operation.');
    if (!process.get_successful()) {
        const message = stderr ? UTF8.decode(stderr.get_data()).trim() : '';
        throw new Error(message || 'Tesseract exited unsuccessfully.');
    }

    return UTF8.decode(stdout.get_data());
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