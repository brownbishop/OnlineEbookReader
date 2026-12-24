import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
// Side-effect import: registers the <foliate-view> custom element.
import 'foliate-js/view.js';
import type {
    FoliateBook,
    FoliateRelocateDetail,
    FoliateSearchResult,
    FoliateViewElement,
} from '@/lib/foliate/types';
import { adaptDocumentColors, LINK_COLOR, THEME_COLORS } from '@/lib/foliate/colors';
import { toTarget } from '@/lib/position';

export interface FoliateReaderStyle {
    fontSize: number;
    lineSpacing: number;
    justify: boolean;
    hyphenate: boolean;
    theme: 'light' | 'dark';
}

export interface FoliateViewHandle {
    next: () => Promise<void>;
    prev: () => Promise<void>;
    goLeft: () => Promise<void>;
    goRight: () => Promise<void>;
    goTo: (target: string | number) => Promise<unknown>;
    goToFraction: (fraction: number) => Promise<void>;
    search: (query: string) => AsyncGenerator<FoliateSearchResult>;
    clearSearch: () => void;
    getSectionFractions: () => number[];
    /** Escape hatch for anything the wrapper doesn't expose. */
    getView: () => FoliateViewElement | null;
}

export interface FoliateViewProps {
    /** File/Blob to render, or a URL foliate-js will fetch. Blobs must be Files with a name (format detection uses it). */
    file: File | string | null;
    /** Where to start: a CFI string or a 0..1 fraction. Only read when a book is opened. */
    initialLocation?: string | number | null;
    flow?: 'paginated' | 'scrolled';
    readerStyle: FoliateReaderStyle;
    className?: string;
    onBookLoaded?: (book: FoliateBook) => void;
    /** The book is open and showing its starting page; moves after this are the reader's own. */
    onReady?: () => void;
    onRelocate?: (detail: FoliateRelocateDetail) => void;
    /** Events from inside the book's own frames, which do not reach the window. */
    onKeyDown?: (event: KeyboardEvent) => void;
    onPointerDown?: (event: PointerEvent) => void;
    /** A tap near the left or right edge of a page. */
    onEdgeTap?: (side: 'left' | 'right') => void;
    onError?: (error: unknown) => void;
}

const getCSS = ({ fontSize, lineSpacing, justify, hyphenate, theme }: FoliateReaderStyle) => {
    const { fg, bg } = THEME_COLORS[theme];
    return `
    @namespace epub "http://www.idpf.org/2007/ops";
    html {
        /* The paginator caches the page background when a section loads and reuses it on
           every repaint; this variable makes it substitute our theme color instead, so the
           background follows theme changes and never ends up the same as the text color. */
        --theme-bg-color: ${bg};
        color-scheme: ${theme};
        font-size: ${fontSize}px !important;
        color: ${fg} !important;
        background: ${bg} !important;
    }
    /* Book colors are kept and adapted to the theme by adaptDocumentColors() */
    body * {
        -webkit-text-fill-color: currentColor !important;
    }
    a:link, a:visited {
        color: ${LINK_COLOR};
    }
    /* Search results are shown as a selection */
    ::selection {
        color: #000 !important;
        -webkit-text-fill-color: #000 !important;
        background: #fcd34d !important;
    }
    p, li, blockquote, dd {
        line-height: ${lineSpacing} !important;
        text-align: ${justify ? 'justify' : 'start'};
        -webkit-hyphens: ${hyphenate ? 'auto' : 'manual'};
        hyphens: ${hyphenate ? 'auto' : 'manual'};
        -webkit-hyphenate-limit-before: 3;
        -webkit-hyphenate-limit-after: 2;
        -webkit-hyphenate-limit-lines: 2;
        hanging-punctuation: allow-end last;
        widows: 2;
    }
    /* prevent the above from overriding the align attribute */
    [align="left"] { text-align: left; }
    [align="right"] { text-align: right; }
    [align="center"] { text-align: center; }
    [align="justify"] { text-align: justify; }
    pre {
        white-space: pre-wrap !important;
    }
    aside[epub|type~="endnote"],
    aside[epub|type~="footnote"],
    aside[epub|type~="note"],
    aside[epub|type~="rearnote"] {
        display: none;
    }
`;
};

/**
 * React wrapper around foliate-js' <foliate-view> custom element.
 * Supports EPUB, MOBI/AZW3, FB2/FBZ and CBZ.
 */
export const FoliateView = forwardRef<FoliateViewHandle, FoliateViewProps>(function FoliateView(
    {
        file, initialLocation, flow = 'paginated', readerStyle, className,
        onBookLoaded, onReady, onRelocate, onKeyDown, onPointerDown, onEdgeTap, onError,
    },
    ref,
) {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<FoliateViewElement | null>(null);

    // Keep latest props in refs so the open effect only re-runs when the file changes.
    const callbacks = { onBookLoaded, onReady, onRelocate, onKeyDown, onPointerDown, onEdgeTap, onError };
    const callbacksRef = useRef(callbacks);
    callbacksRef.current = callbacks;
    const initialLocationRef = useRef(initialLocation);
    initialLocationRef.current = initialLocation;
    const cssRef = useRef(getCSS(readerStyle));
    cssRef.current = getCSS(readerStyle);
    const flowRef = useRef(flow);
    flowRef.current = flow;
    const themeRef = useRef(readerStyle.theme);
    themeRef.current = readerStyle.theme;

    useImperativeHandle(ref, () => ({
        next: async () => { await viewRef.current?.next(); },
        prev: async () => { await viewRef.current?.prev(); },
        goLeft: async () => { await viewRef.current?.goLeft(); },
        goRight: async () => { await viewRef.current?.goRight(); },
        goTo: async (target) => viewRef.current?.goTo(target),
        goToFraction: async (fraction) => { await viewRef.current?.goToFraction(fraction); },
        search: async function* (query) {
            const view = viewRef.current;
            if (!view) return;
            yield* view.search({ query });
        },
        clearSearch: () => viewRef.current?.clearSearch(),
        getSectionFractions: () => viewRef.current?.getSectionFractions() ?? [],
        getView: () => viewRef.current,
    }), []);

    // Open / close the book
    useEffect(() => {
        const container = containerRef.current;
        if (!file || !container) return;

        let cancelled = false;
        const view = document.createElement('foliate-view') as FoliateViewElement;
        view.style.display = 'block';
        view.style.width = '100%';
        view.style.height = '100%';
        container.append(view);

        // The view's own relocate event leaves out why and where within the section the page moved, so
        // listen to the renderer. The view listens to it first, so its lastLocation is already up to date.
        const handleRelocate = (e: Event) => {
            const { reason, index, fraction, size } = (e as CustomEvent<{
                reason?: string | null; index: number; fraction: number; size?: number;
            }>).detail;
            if (cancelled || !view.lastLocation) return;
            callbacksRef.current.onRelocate?.({
                ...view.lastLocation, reason, index, sectionFraction: fraction, pageSize: size,
            });
        };
        // Mouse clicks are left alone: they are used to select text, and there are buttons and keys for turning pages
        let isTap = false;
        const handlePointerDown = (e: PointerEvent) => {
            const selection = (e.currentTarget as Document).getSelection?.();
            isTap = e.pointerType === 'touch' && (!selection || selection.isCollapsed);
            callbacksRef.current.onPointerDown?.(e);
        };
        const handleClick = (e: MouseEvent) => {
            const scrolls = flowRef.current === 'scrolled' && !view.isFixedLayout;
            if (!isTap || scrolls || (e.target as Element).closest('a, button, input, select, textarea, audio, video')) return;
            // Inside a page, positions are relative to its frame, which can be scaled and much wider than the screen
            const frame = e.view?.frameElement as HTMLElement | null | undefined;
            const box = frame?.getBoundingClientRect();
            const x = frame && box ? box.left + e.clientX * (box.width / frame.offsetWidth) : e.clientX;
            const { left, width } = container.getBoundingClientRect();
            const position = (x - left) / width;
            if (position < 0.2) callbacksRef.current.onEdgeTap?.('left');
            else if (position > 0.8) callbacksRef.current.onEdgeTap?.('right');
        };
        // The margins around the page are outside its frame
        view.addEventListener('pointerdown', handlePointerDown);
        view.addEventListener('click', handleClick);

        // Each section is rendered in its own iframe, so input there needs its own listeners.
        // Our stylesheet is already applied at this point, so colors can be adapted before display.
        const handleLoad = (e: Event) => {
            const { doc } = (e as CustomEvent<{ doc: Document }>).detail;
            doc.addEventListener('keydown', (e) => callbacksRef.current.onKeyDown?.(e));
            doc.addEventListener('pointerdown', handlePointerDown);
            doc.addEventListener('click', handleClick);
            // Fixed-layout pages are designed as a whole, often with text placed over images
            if (!view.isFixedLayout) adaptDocumentColors(doc, themeRef.current);
        };

        view.addEventListener('load', handleLoad);

        (async () => {
            await view.open(file);
            if (cancelled) return;
            viewRef.current = view;
            view.renderer.addEventListener('relocate', handleRelocate);
            view.renderer.setAttribute('flow', flowRef.current);
            view.renderer.setStyles?.(cssRef.current);
            callbacksRef.current.onBookLoaded?.(view.book);

            const start = initialLocationRef.current;
            if (typeof start === 'number' && start > 0) await view.renderer.goTo(toTarget(view.book.sections, start * 100));
            else if (typeof start === 'string' && start) await view.init({ lastLocation: start });
            else await view.init({ showTextStart: true });
            if (!cancelled) callbacksRef.current.onReady?.();
        })().catch(error => {
            if (!cancelled) callbacksRef.current.onError?.(error);
        });

        return () => {
            cancelled = true;
            view.removeEventListener('load', handleLoad);
            // Closing fails if the book was still opening and no page has been shown yet
            if (view.renderer?.getContents?.().length) view.close();
            view.remove();
            if (viewRef.current === view) viewRef.current = null;
        };
    }, [file]);

    // Live-update styles and flow
    const css = getCSS(readerStyle);
    useEffect(() => {
        viewRef.current?.renderer?.setStyles?.(css);
    }, [css]);

    useEffect(() => {
        const view = viewRef.current;
        if (!view || view.isFixedLayout) return;
        for (const { doc } of view.renderer.getContents?.() ?? []) adaptDocumentColors(doc, readerStyle.theme);
    }, [readerStyle.theme]);

    useEffect(() => {
        viewRef.current?.renderer?.setAttribute('flow', flow);
    }, [flow]);

    return <div ref={containerRef} className={className} />;
});

export default FoliateView;
