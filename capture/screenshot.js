import Gio from 'gi://Gio';
import Shell from 'gi://Shell';

export async function captureArea(region) {
    const {x, y, width, height} = region;
    if (width <= 0 || height <= 0)
        throw new Error('The selected region is too small to capture.');

    const screenshot = new Shell.Screenshot();
    const stream = Gio.MemoryOutputStream.new_resizable();
    try {
        await screenshot.screenshot_area(x, y, width, height, stream);
        stream.close(null);
        return stream.steal_as_bytes();
    } finally {
        if (!stream.is_closed())
            stream.close(null);
    }
}