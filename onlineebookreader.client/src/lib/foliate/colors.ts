// Adapts a book's own colors to the reader theme instead of discarding them.
// - Light theme: book colors are kept as-is.
// - Dark theme: lightness is inverted (hue/saturation kept), so black text becomes light,
//   a pale-yellow box becomes a dark-yellow one, etc.
// In both themes every element's text is then checked against the background it actually
// sits on and nudged lighter/darker until it reaches a readable contrast ratio, so text can
// never end up the same color as its background.

type RGBA = [number, number, number, number];

export const THEME_COLORS = {
    light: { fg: '#1a1a1a', bg: '#ffffff' },
    dark: { fg: '#e4e4e7', bg: '#18181b' },
};

/** Default link color for books that don't style links. Same in both themes: it is
 *  treated like a book color, so dark mode inverts it like everything else. */
export const LINK_COLOR = '#4f46e5';

const MIN_CONTRAST = 4.5; // WCAG AA for body text

interface OriginalColors {
    /** Color the book set on this element, or null if it just inherits from its parent. */
    color: RGBA | null;
    /** Background color the book set on this element, or null if transparent. */
    background: RGBA | null;
}

// Original colors are captured once per document, before we touch anything, so the
// adaptation can be re-run from scratch whenever the theme changes.
const originals = new WeakMap<Document, Map<Element, OriginalColors>>();

const parseColor = (value: string): RGBA | null => {
    const m = value.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
    if (!m) return null;
    const alpha = m[4] === undefined ? 1
        : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return [+m[1], +m[2], +m[3], alpha];
};

const hexToRGBA = (hex: string): RGBA => {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
};

const toCSS = ([r, g, b, a]: RGBA) =>
    `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a})`;

const sameColor = (a: RGBA | null, b: RGBA | null) =>
    !!a && !!b && a.every((v, i) => Math.abs(v - b[i]) < 0.5);

const rgbToHsl = ([r, g, b]: RGBA): [number, number, number] => {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0)
        : max === g ? (b - r) / d + 2
        : (r - g) / d + 4;
    return [h / 6, s, l];
};

const hslToRgb = (h: number, s: number, l: number, a: number): RGBA => {
    if (s === 0) return [l * 255, l * 255, l * 255, a];
    const hue = (p: number, q: number, t: number) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255, a];
};

const invertLightness = (c: RGBA): RGBA => {
    const [h, s, l] = rgbToHsl(c);
    return hslToRgb(h, s, 1 - l, c[3]);
};

const luminance = ([r, g, b]: RGBA) => {
    const channel = (v: number) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

const contrast = (a: RGBA, b: RGBA) => {
    const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (l1 + 0.05) / (l2 + 0.05);
};

/** Alpha-composites `top` over an opaque `bottom`. */
const composite = (top: RGBA, bottom: RGBA): RGBA => {
    const a = top[3];
    return [
        top[0] * a + bottom[0] * (1 - a),
        top[1] * a + bottom[1] * (1 - a),
        top[2] * a + bottom[2] * (1 - a),
        1,
    ];
};

/** Moves `fg` lighter or darker (keeping its hue) until it is readable on `bg`. */
const ensureContrast = (fg: RGBA, bg: RGBA): RGBA => {
    const opaqueFg = composite(fg, bg);
    if (contrast(opaqueFg, bg) >= MIN_CONTRAST) return fg;

    const [h, s, l] = rgbToHsl(opaqueFg);
    // Go towards whichever extreme (white or black) can contrast more with this background.
    const lighten = contrast([255, 255, 255, 1], bg) >= contrast([0, 0, 0, 1], bg);
    for (let step = 1; step <= 20; step++) {
        const nl = lighten ? l + (1 - l) * step / 20 : l - l * step / 20;
        const candidate = hslToRgb(h, s, nl, 1);
        if (contrast(candidate, bg) >= MIN_CONTRAST) return candidate;
    }
    return lighten ? [255, 255, 255, 1] : [0, 0, 0, 1];
};

// Media keeps its own colors. (EPUB sections are XHTML, where tag names are lowercase.)
const SKIP = new Set(['img', 'svg', 'video', 'canvas', 'picture', 'image', 'iframe']);

const captureOriginals = (doc: Document) => {
    const view = doc.defaultView;
    if (!view || !doc.body) return null;
    const map = new Map<Element, OriginalColors>();
    const computedColor = new Map<Element, RGBA | null>();

    const visit = (el: Element, parentColor: RGBA | null) => {
        if (SKIP.has(el.localName.toLowerCase())) return;
        const style = view.getComputedStyle(el);
        const color = parseColor(style.color);
        const background = parseColor(style.backgroundColor);
        computedColor.set(el, color);
        map.set(el, {
            // Inherited colors (same as parent) aren't the book's choice for this element.
            color: color && !sameColor(color, parentColor) ? color : null,
            background: background && background[3] > 0 ? background : null,
        });
        for (const child of el.children) visit(child, color);
    };
    visit(doc.body, parseColor(view.getComputedStyle(doc.documentElement).color));
    return map;
};

/**
 * Re-colors a section document for the given theme. Safe to call repeatedly
 * (e.g. on every theme change); it always starts from the book's original colors.
 */
export const adaptDocumentColors = (doc: Document, theme: 'light' | 'dark') => {
    let map = originals.get(doc);
    if (!map) {
        const captured = captureOriginals(doc);
        if (!captured) return;
        map = captured;
        originals.set(doc, map);
    }

    const themeFg = hexToRGBA(THEME_COLORS[theme].fg);
    const themeBg = hexToRGBA(THEME_COLORS[theme].bg);
    const adapt = (c: RGBA) => theme === 'dark' ? invertLightness(c) : c;

    const visit = (el: Element, parentFg: RGBA, parentBg: RGBA) => {
        const orig = map.get(el);
        if (!orig) return;
        const style = (el as HTMLElement).style;
        if (!style) return;

        // The page background is the theme background (handled by the paginator), so ignore body's.
        let bg = parentBg;
        if (orig.background && el !== doc.body) {
            const adapted = adapt(orig.background);
            bg = composite(adapted, parentBg);
            style.setProperty('background-color', toCSS(adapted), 'important');
        }

        const ownFg = orig.color ? adapt(orig.color) : parentFg;
        const fg = ensureContrast(ownFg, bg);
        if (orig.color || !sameColor(fg, parentFg)) style.setProperty('color', toCSS(fg), 'important');
        else style.removeProperty('color');

        for (const child of el.children) visit(child, fg, bg);
    };
    visit(doc.body, themeFg, themeBg);
};
