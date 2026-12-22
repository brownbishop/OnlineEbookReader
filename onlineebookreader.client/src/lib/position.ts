export interface SizedSection {
    linear?: string;
    size?: number;
}

const sizeOf = (section: SizedSection | null) =>
    section && section.linear !== 'no' && section.size && section.size > 0 ? section.size : 0;

/**
 * Where the reader is, as a percentage of the book (0-100).
 *
 * Uses the middle of the page: jumping back to a page's start or end can round to the page before or
 * after it, so the place would creep each time a book is reopened.
 */
export function toPercent(
    sections: Array<SizedSection | null>,
    index: number,
    fraction: number,
    pageSize = 0,
): number {
    const sizes = sections.map(sizeOf);
    const total = sizes.reduce((a, b) => a + b, 0);
    if (!total) return 0;
    const before = sizes.slice(0, index).reduce((a, b) => a + b, 0);
    const percent = ((before + (fraction + pageSize / 2) * sizes[index]) / total) * 100;
    return Math.min(100, Math.max(0, Number(percent.toFixed(4))));
}

/** The section, and the fraction within it, to jump to for a percentage from toPercent. */
export function toTarget(sections: Array<SizedSection | null>, percent: number): { index: number; anchor: number } {
    const sizes = sections.map(sizeOf);
    const wanted = (percent / 100) * sizes.reduce((a, b) => a + b, 0);
    let before = 0;
    for (const [index, size] of sizes.entries()) {
        if (size && wanted < before + size) return { index, anchor: Math.max(0, wanted - before) / size };
        before += size;
    }
    // 100%: the end of the last section that is part of the reading order
    return { index: Math.max(0, sizes.findLastIndex((size) => size > 0)), anchor: 1 };
}
