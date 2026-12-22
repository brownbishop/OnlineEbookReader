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
    sections: { id: string; linear?: string }[];
    dir?: 'ltr' | 'rtl';
    getCover?: () => Promise<Blob | null> | Blob | null;
}

export interface FoliateRelocateDetail {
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

export interface FoliateRenderer extends HTMLElement {
    setStyles?: (styles: string | [string, string]) => void;
    getContents?: () => { index: number; doc: Document }[];
    next: (distance?: number) => Promise<void>;
    prev: (distance?: number) => Promise<void>;
}

export interface FoliateViewElement extends HTMLElement {
    book: FoliateBook;
    renderer: FoliateRenderer;
    lastLocation: FoliateRelocateDetail | null;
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
    search: (opts: { query: string; index?: number; matchCase?: boolean; matchDiacritics?: boolean; matchWholeWords?: boolean }) => AsyncGenerator<FoliateSearchResult>;
    clearSearch: () => void;
}
