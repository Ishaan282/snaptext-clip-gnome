import Gio from 'gi://Gio';
import Shell from 'gi://Shell';

export async function captureArea(region, onCaptured = () => {}) {
    const {x, y, width, height} = region;
    if (width <= 0 || height <= 0)
        throw new Error('The selected region is too small to capture.');

    const screenshot = new Shell.Screenshot();
    // Emitted once the pixels are read, before the slower PNG encoding.
    const capturedId = screenshot.connect('screenshot-taken', () => onCaptured());
    const stream = Gio.MemoryOutputStream.new_resizable();
    try {
        await screenshot.screenshot_area(x, y, width, height, stream);
        stream.close(null);
        return stream.steal_as_bytes();
    } finally {
        screenshot.disconnect(capturedId);
        onCaptured();
        if (!stream.is_closed())
            stream.close(null);
    }
}