// AUTO-GENERATED from src/domain/fulltext/pdf-geometry-join.ts — do not edit directly.
const DEFAULT_FONT_HEIGHT = 10;
function getCoord(val) {
    return typeof val === 'number' && Number.isFinite(val) ? val : 0; // invariant-ok: coordinate fallback
}
function getPositiveDimension(val, fallback) {
    return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : fallback; // invariant-ok: dimension fallback
}
export function joinPdfTextItems(items) {
    let text = '';
    const itemOffsets = [];
    let prevItem = null;
    for (let i = 0; i < items.length; i += 1) {
        const it = items[i];
        if (!it)
            continue;
        const str = it.str;
        if (prevItem !== null) {
            if (prevItem.hasEOL) {
                text += '\n';
            }
            else {
                const prevTransform = prevItem.transform ?? [1, 0, 0, 1, 0, 0];
                const currTransform = it.transform ?? [1, 0, 0, 1, 0, 0];
                const prevY = getCoord(prevTransform[5]);
                const currY = getCoord(currTransform[5]);
                const prevFontHeight = getPositiveDimension(Math.abs(getCoord(prevTransform[3])), getPositiveDimension(Math.abs(getCoord(currTransform[3])), DEFAULT_FONT_HEIGHT));
                const isSameLine = Math.abs(currY - prevY) < 0.5 * prevFontHeight;
                if (!isSameLine) {
                    text += '\n';
                }
                else {
                    const prevRight = getCoord(prevTransform[4]) + getCoord(prevItem.width);
                    const currLeft = getCoord(currTransform[4]);
                    const horizontalGap = currLeft - prevRight;
                    const hasBoundarySpace = prevItem.str.endsWith(' ') || str.startsWith(' ');
                    if (!hasBoundarySpace && horizontalGap > 0.2 * prevFontHeight) {
                        text += ' ';
                    }
                }
            }
        }
        const start = text.length;
        text += str;
        const end = text.length;
        const transform = it.transform ? Array.from(it.transform) : [1, 0, 0, 1, 0, 0];
        const width = getCoord(it.width);
        const height = getPositiveDimension(it.height, Math.abs(getCoord(transform[3])));
        itemOffsets.push({
            itemIndex: i,
            start,
            end,
            transform,
            width,
            height,
        });
        prevItem = it;
    }
    if (prevItem !== null && prevItem.hasEOL) {
        text += '\n';
    }
    return { text, itemOffsets };
}
export function findItemRectsForRange(itemOffsets, startChar, endChar) {
    const result = [];
    for (const item of itemOffsets) {
        if (item.start < endChar && item.end > startChar) {
            const x = getCoord(item.transform[4]);
            const y = getCoord(item.transform[5]);
            result.push({
                itemIndex: item.itemIndex,
                x,
                y,
                width: item.width,
                height: item.height,
            });
        }
    }
    return result;
}
