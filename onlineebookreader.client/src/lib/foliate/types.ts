// Minimal type declarations for the parts of foliate-js we use.
// foliate-js ships plain ES modules without types: https://github.com/johnfactotum/foliate-js

export interface FoliateTOCItem {
    label: string;
    href: string;
    subitems?: FoliateTOCItem[] | null;
}

export interface FoliateBook {
    metadata?: {
        title?: string | Record<string, string>;
        author?: unknown;
        language?: string | string[];
    };
    toc?: FoliateTOCItem[];
    sections: { id: string; linear?: string; size?: number; createDocument?: () => Promise<Document> | Document }[];
    dir?: 'ltr' | 'rtl';
    getCover?: () => Promise<Blob | null> | Blob | null;
}

export interface FoliateRelocateDetail {
    /** Why the page moved. 'anchor' is only a re-layout of the current page (resize, new font size). */
    reason?: string | null;
    /** Section being shown, how far into it the page starts (0..1), and the page's share of it if paginated. */
    index: number;
    sectionFraction: number;
    pageSize?: number;
    /** End of the page as a fraction of the whole book. */
    fraction: number;
    section?: { current: number; total: number };
    location?: { current: number; next: number; total: number };
    tocItem?: FoliateTOCItem | null;
    pageItem?: { label: string } | null;
    cfi: string;
    range?: Range;
}

export interface FoliateSearchExcerpt {
    pre: string;
    match: string;
    post: string;
}

export type FoliateSearchResult =
    | 'done'
    | { progress: number }
    | { label: string; subitems: { cfi: string; excerpt: FoliateSearchExcerpt }[] };

/** A place in the book: a section, and a fraction, range or element within it. */
export interface FoliateTarget {
    index: number;
    anchor?: number | ((doc: Document) => Range | Element | number);
}

export interface FoliateRenderer extends HTMLElement {
    goTo: (target: FoliateTarget) => Promise<void>;
    /** Scrolled length of the section and the end of the visible part. Not set for fixed layouts. */
    viewSize?: number;
    end?: number;
    setStyles?: (styles: string | [string, string]) => void;
    getContents?: () => { index: number; doc: Document }[];
    next: (distance?: number) => Promise<void>;
    prev: (distance?: number) => Promise<void>;
}

export interface FoliateViewElement extends HTMLElement {
    book: FoliateBook;
    renderer: FoliateRenderer;
    isFixedLayout: boolean;
    lastLocation: Omit<FoliateRelocateDetail, 'reason' | 'index' | 'sectionFraction' | 'pageSize'> | null;
    open: (book: string | Blob | File) => Promise<void>;
    close: () => void;
    init: (opts: { lastLocation?: string | { fraction: number } | null; showTextStart?: boolean }) => Promise<void>;
    goTo: (target: string | number) => Promise<unknown>;
    goToFraction: (fraction: number) => Promise<void>;
    goLeft: () => Promise<void>;
    goRight: () => Promise<void>;
    prev: (distance?: number) => Promise<void>;
    next: (distance?: number) => Promise<void>;
    getSectionFractions: () => number[];
    getProgressOf: (index: number, range?: Range) => { tocItem?: FoliateTOCItem | null };
    search: (opts: { query: string; index?: number; matchCase?: boolean; matchDiacritics?: boolean; matchWholeWords?: boolean }) => AsyncGenerator<FoliateSearchResult>;
    clearSearch: () => void;
}
