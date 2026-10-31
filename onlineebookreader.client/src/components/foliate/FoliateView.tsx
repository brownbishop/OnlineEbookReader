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
    onRelocate?: (detail: FoliateRelocateDetail) => void;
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

const isTypingTarget = (target: EventTarget | null) =>
    target instanceof HTMLElement
    && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/**
 * React wrapper around foliate-js' <foliate-view> custom element.
 * Supports EPUB, MOBI/AZW3, FB2/FBZ and CBZ.
 */
export const FoliateView = forwardRef<FoliateViewHandle, FoliateViewProps>(function FoliateView(
    { file, initialLocation, flow = 'paginated', readerStyle, className, onBookLoaded, onRelocate, onError },
    ref,
) {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<FoliateViewElement | null>(null);

    // Keep latest props in refs so the open effect only re-runs when the file changes.
    const callbacksRef = useRef({ onBookLoaded, onRelocate, onError });
    callbacksRef.current = { onBookLoaded, onRelocate, onError };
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

        const handleKeydown = (e: KeyboardEvent) => {
            if (isTypingTarget(e.target)) return;
            if (e.key === 'ArrowLeft' || e.key === 'PageUp') view.goLeft();
            else if (e.key === 'ArrowRight' || e.key === 'PageDown') view.goRight();
        };
        const handleRelocate = (e: Event) =>
            callbacksRef.current.onRelocate?.((e as CustomEvent<FoliateRelocateDetail>).detail);
        // Each section is rendered in its own iframe, so keys pressed there need their own listener.
        // Our stylesheet is already applied at this point, so colors can be adapted before display.
        const handleLoad = (e: Event) => {
            const { doc } = (e as CustomEvent<{ doc: Document }>).detail;
            doc.addEventListener('keydown', handleKeydown);
            adaptDocumentColors(doc, themeRef.current);
        };

        view.addEventListener('relocate', handleRelocate);
        view.addEventListener('load', handleLoad);
        window.addEventListener('keydown', handleKeydown);

        (async () => {
            await view.open(file);
            if (cancelled) return;
            viewRef.current = view;
            view.renderer.setAttribute('flow', flowRef.current);
            view.renderer.setStyles?.(cssRef.current);
            callbacksRef.current.onBookLoaded?.(view.book);

            const start = initialLocationRef.current;
            if (typeof start === 'number' && start > 0) await view.init({ lastLocation: { fraction: start } });
            else if (typeof start === 'string' && start) await view.init({ lastLocation: start });
            else await view.init({ showTextStart: true });
        })().catch(error => {
            if (!cancelled) callbacksRef.current.onError?.(error);
        });

        return () => {
            cancelled = true;
            window.removeEventListener('keydown', handleKeydown);
            view.removeEventListener('relocate', handleRelocate);
            view.removeEventListener('load', handleLoad);
            view.close();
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
        for (const { doc } of viewRef.current?.renderer?.getContents?.() ?? [])
            adaptDocumentColors(doc, readerStyle.theme);
    }, [readerStyle.theme]);

    useEffect(() => {
        viewRef.current?.renderer?.setAttribute('flow', flow);
    }, [flow]);

    return <div ref={containerRef} className={className} />;
});

export default FoliateView;
