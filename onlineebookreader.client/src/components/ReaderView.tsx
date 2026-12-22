import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, List, Search, Settings2 } from 'lucide-react';
import { Reader, ReaderContent, type Book as Epub } from 'react-ebookjs';
import { Link } from 'react-router-dom';

import { ThemeToggle } from '@/components/Navbar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { findMatches, matchRange, MAX_RESULTS, type SearchResult } from '@/lib/bookSearch';
import { toPercent, toTarget, type SizedSection } from '@/lib/position';
import { useAppState, type Book } from '@/lib/store';

const SAVE_DELAY = 1000;

/** The parts of react-ebookjs's paginated and fixed-layout elements used here. */
interface Renderer extends HTMLElement {
    goTo: (target: { index: number; anchor?: number | ((doc: Document) => Range | Element | number) }) => Promise<void>;
    next: () => Promise<void>;
    prev: () => Promise<void>;
    getContents: () => Array<{ doc: Document | null }>;
    destroy: () => void;
    viewSize?: number;
    end?: number;
}

interface Relocation {
    reason: string | null;
    index: number;
    fraction: number;
    size?: number;
}

const defaultSettings = {
    fontSize: 16,
    lineSpacing: 1.5,
    justify: true,
    hyphenate: true,
    flow: 'paginated' as 'paginated' | 'scrolled',
};
type Settings = typeof defaultSettings;

function loadSettings(): Settings {
    try {
        return { ...defaultSettings, ...JSON.parse(localStorage.getItem('readerSettings') ?? '{}') };
    } catch {
        return defaultSettings;
    }
}

/** Books follow the system theme and often set their own colours; make them follow the app instead. */
function themeDocument(doc: Document, theme: 'light' | 'dark') {
    doc.documentElement.style.setProperty('color-scheme', theme, 'important');
    let style = doc.getElementById('app-theme');
    if (!style) {
        style = doc.createElementNS('http://www.w3.org/1999/xhtml', 'style');
        style.id = 'app-theme';
        (doc.head ?? doc.documentElement).append(style);
    }
    style.textContent = `html, body { background: none !important; }
        ::selection { background: #fcd34d !important; color: #000 !important; }` + (theme === 'dark'
        ? `html { color: #e4e4e7 !important; }
           body, body *:not(a, a *, svg *) { color: inherit !important; }
           body * { background-color: transparent !important; }
           a, a * { color: #93c5fd !important; }`
        : 'html { color: #18181b; }');
}

function flattenToc(epub: Epub) {
    const flat: Array<{ label: string; index: number }> = [];
    const visit = (items: Epub['toc'] | null | undefined) => items?.forEach((item) => {
        const index = item.href ? epub.resolveHref?.(item.href)?.index : undefined;
        if (index !== undefined && index >= 0) flat.push({ label: item.label.trim(), index });
        visit(item.subitems);
    });
    visit(epub.toc);
    return flat;
}

export function ReaderView({ book, epub }: { book: Book; epub: Epub }) {
    const { theme, syncBookProgress } = useAppState();
    const containerRef = useRef<HTMLDivElement>(null);
    const [settings, setSettings] = useState(loadSettings);
    const [isReady, setIsReady] = useState(false);
    const [percent, setPercent] = useState(Number(book.progress));
    const [dragged, setDragged] = useState<number | null>(null);
    const [section, setSection] = useState(0);
    const [saveError, setSaveError] = useState('');
    const [panel, setPanel] = useState<'contents' | 'search' | 'settings' | null>(null);

    const isFixedLayout = epub.rendition?.layout === 'pre-paginated';
    const sections = useMemo(() => (epub.sections ?? []) as Array<SizedSection | null>, [epub]);
    const toc = useMemo(() => flattenToc(epub), [epub]);
    const chapterOf = useCallback(
        (index: number) => toc.filter((item) => item.index <= index).at(-1)?.label ?? '',
        [toc],
    );

    const getRenderer = () =>
        containerRef.current?.querySelector<Renderer>('foliate-paginator, foliate-fxl') ?? null;

    const goToPercent = useCallback(
        async (percent: number) => getRenderer()?.goTo(toTarget(sections, percent)),
        [sections],
    );

    // Saving the position: shortly after the last page turn, and always before leaving
    const pending = useRef<number | null>(null);
    const timer = useRef(0);
    const flush = useCallback(() => {
        clearTimeout(timer.current);
        if (pending.current === null) return;
        const progress = pending.current;
        pending.current = null;
        syncBookProgress(book.id, progress)
            .then(() => setSaveError(''))
            .catch(() => {
                pending.current ??= progress; // retried with the next page turn or on leaving
                setSaveError('Your place could not be saved');
            });
    }, [book.id, syncBookProgress]);

    useEffect(() => {
        const onHide = () => document.visibilityState === 'hidden' && flush();
        document.addEventListener('visibilitychange', onHide);
        window.addEventListener('pagehide', flush);
        return () => {
            document.removeEventListener('visibilitychange', onHide);
            window.removeEventListener('pagehide', flush);
            flush();
        };
    }, [flush]);

    // Restore the saved position first; nothing is saved until that is done
    const savedProgress = useRef(Number(book.progress));
    useEffect(() => {
        const renderer = getRenderer();
        if (!renderer) return;
        const lastSection = sections.findLastIndex((s) => s && s.linear !== 'no');
        let phase: 'opening' | 'restoring' | 'ready' = 'opening';
        let cancelled = false;

        const finish = () => {
            phase = 'ready';
            setIsReady(true);
        };
        const restore = async () => {
            // The renderer silently ignores jumps while it is still busy opening, so repeat until one lands
            for (let i = 0; i < 50 && phase === 'restoring' && !cancelled; i++) {
                await goToPercent(savedProgress.current);
                await new Promise((resolve) => setTimeout(resolve, 50));
            }
            if (phase === 'restoring' && !cancelled) finish();
        };

        const onRelocate = (event: Event) => {
            const { reason, index, fraction, size } = (event as CustomEvent<Relocation>).detail;
            // Only a re-layout of the current page (opening, resizing, changing the font), not a move
            if (reason === 'anchor') return;
            if (phase === 'opening') {
                if (savedProgress.current > 0) {
                    phase = 'restoring';
                    restore();
                    return;
                }
            }
            setSection(index);
            if (phase !== 'ready') {
                finish();
                return;
            }
            const atEnd = index === lastSection && (size === undefined
                ? (renderer.viewSize ?? 0) - (renderer.end ?? 0) <= 2
                : fraction + size > 0.9999);
            const position = atEnd ? 100 : toPercent(sections, index, fraction, size);
            setPercent(position);
            pending.current = position;
            clearTimeout(timer.current);
            timer.current = window.setTimeout(flush, SAVE_DELAY);
        };
        renderer.addEventListener('relocate', onRelocate);
        return () => {
            cancelled = true;
            renderer.removeEventListener('relocate', onRelocate);
        };
    }, [sections, goToPercent, flush]);

    // react-ebookjs leaves its observers running, which then fail on the removed page
    useEffect(() => {
        const renderer = getRenderer();
        return () => {
            if (renderer?.getContents().length) renderer.destroy();
        };
    }, []);

    const turn = useCallback((direction: 'left' | 'right' | 'next' | 'prev') => {
        const renderer = getRenderer();
        const forward = direction === 'next' || direction === (epub.dir === 'rtl' ? 'left' : 'right');
        if (forward) renderer?.next();
        else renderer?.prev();
    }, [epub.dir]);

    // Keyboard and theme, both in the page and inside the book's own frame
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            const target = event.target as Element | null;
            if (!isReady || panel || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
            if (target?.closest?.('input, textarea, select, [contenteditable]')) return;
            const isSpace = event.key === ' ' && !target?.closest?.('button, a');
            if (event.key === 'ArrowLeft') turn('left');
            else if (event.key === 'ArrowRight') turn('right');
            else if (event.key === 'PageDown' || (isSpace && !event.shiftKey)) turn('next');
            else if (event.key === 'PageUp' || (isSpace && event.shiftKey)) turn('prev');
            else return;
            event.preventDefault();
        };
        const closePanel = () => setPanel(null);
        const attached = new Set<Document>();
        const attach = (doc: Document | null) => {
            if (!doc) return;
            if (!isFixedLayout) themeDocument(doc, theme);
            doc.addEventListener('keydown', onKeyDown);
            doc.addEventListener('pointerdown', closePanel);
            attached.add(doc);
        };
        const onLoad = (event: Event) => attach((event as CustomEvent<{ doc: Document }>).detail.doc);

        const renderer = getRenderer();
        renderer?.addEventListener('load', onLoad);
        renderer?.getContents().forEach(({ doc }) => attach(doc));
        window.addEventListener('keydown', onKeyDown);
        return () => {
            renderer?.removeEventListener('load', onLoad);
            window.removeEventListener('keydown', onKeyDown);
            attached.forEach((doc) => {
                doc.removeEventListener('keydown', onKeyDown);
                doc.removeEventListener('pointerdown', closePanel);
            });
        };
    }, [isReady, panel, theme, turn, isFixedLayout]);

    useEffect(() => {
        const previous = document.title;
        document.title = book.title;
        return () => {
            document.title = previous;
        };
    }, [book.title]);

    const change = (changes: Partial<Settings>) => {
        const next = { ...settings, ...changes };
        setSettings(next);
        localStorage.setItem('readerSettings', JSON.stringify(next));
    };

    const goToHref = (href: string) => {
        const target = epub.resolveHref?.(href);
        if (target) getRenderer()?.goTo(target);
        setPanel(null);
    };

    const goToResult = async (result: SearchResult) => {
        setPanel(null);
        const renderer = getRenderer();
        await renderer?.goTo({ index: result.index, anchor: (doc) => matchRange(doc, result) });
        const doc = renderer?.getContents()[0]?.doc;
        const selection = doc?.getSelection();
        if (!doc || !selection) return;
        selection.removeAllRanges();
        selection.addRange(matchRange(doc, result));
    };

    const commitDrag = () => {
        if (dragged === null) return;
        goToPercent(dragged);
        setDragged(null);
    };

    const shown = Math.floor(dragged ?? percent);
    const chapter = chapterOf(section);

    return (
        <div className="flex h-dvh flex-col bg-white text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100">
            <header className="flex h-14 shrink-0 items-center gap-1 border-b px-2 dark:border-zinc-700">
                <Button variant="ghost" size="icon" asChild>
                    <Link to="/library" aria-label="Back to library" title="Back to library"><ArrowLeft /></Link>
                </Button>
                <div className="min-w-0 flex-1 px-1">
                    <h1 className="truncate text-sm font-semibold">{book.title}</h1>
                    <p className="truncate text-xs text-zinc-600 dark:text-zinc-400">{chapter}</p>
                </div>
                <Button variant="ghost" size="icon" aria-label="Contents" title="Contents" onClick={() => setPanel('contents')}>
                    <List />
                </Button>
                <Button variant="ghost" size="icon" aria-label="Search in book" title="Search in book" onClick={() => setPanel('search')}>
                    <Search />
                </Button>
                <Popover open={panel === 'settings'} onOpenChange={(open) => setPanel(open ? 'settings' : null)}>
                    <PopoverTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label="Reading settings" title="Reading settings">
                            <Settings2 />
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" aria-label="Reading settings">
                        <SettingsPanel settings={settings} change={change} />
                    </PopoverContent>
                </Popover>
                <ThemeToggle />
            </header>

            <main ref={containerRef} className="relative min-h-0 flex-1" aria-busy={!isReady}>
                <Reader book={epub}>
                    <ReaderContent {...settings} />
                </Reader>
                {!isReady && (
                    <div role="status" className="absolute inset-0 flex items-center justify-center bg-white text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
                        Opening your book…
                    </div>
                )}
            </main>

            <footer className="flex shrink-0 items-center gap-2 border-t px-2 py-2 dark:border-zinc-700">
                <Button variant="ghost" disabled={!isReady} onClick={() => turn('prev')} aria-label="Previous page">
                    <ChevronLeft />
                    <span className="hidden sm:inline">Previous</span>
                </Button>
                <div className="min-w-0 flex-1 text-center">
                    <input
                        type="range"
                        min="0"
                        max="100"
                        step="0.1"
                        disabled={!isReady}
                        value={dragged ?? percent}
                        aria-label="Position in book"
                        aria-valuetext={`${shown}%`}
                        onChange={(e) => setDragged(Number(e.target.value))}
                        onPointerUp={commitDrag}
                        onKeyUp={commitDrag}
                        onBlur={commitDrag}
                        className="block w-full cursor-pointer accent-amber-600"
                    />
                    <span className="text-xs">{shown}%</span>
                    {saveError && <span role="alert" className="ml-2 text-xs text-red-700 dark:text-red-400">{saveError}</span>}
                </div>
                <Button variant="ghost" disabled={!isReady} onClick={() => turn('next')} aria-label="Next page">
                    <span className="hidden sm:inline">Next</span>
                    <ChevronRight />
                </Button>
            </footer>

            <Sheet open={panel === 'contents'} onOpenChange={(open) => !open && setPanel(null)}>
                <SheetContent side="left" className="flex flex-col">
                    <SheetHeader>
                        <SheetTitle>Contents</SheetTitle>
                        <SheetDescription className="sr-only">Choose a chapter to go to it</SheetDescription>
                    </SheetHeader>
                    <nav aria-label="Table of contents" className="-mx-2 min-h-0 overflow-y-auto">
                        {epub.toc?.length
                            ? <TocList items={epub.toc} current={chapter} onSelect={goToHref} />
                            : <p className="px-2 text-sm text-muted-foreground">This book has no table of contents.</p>}
                    </nav>
                </SheetContent>
            </Sheet>

            <Sheet open={panel === 'search'} onOpenChange={(open) => !open && setPanel(null)}>
                <SheetContent className="flex flex-col">
                    <SheetHeader>
                        <SheetTitle>Search in book</SheetTitle>
                        <SheetDescription className="sr-only">Choose a result to go to it</SheetDescription>
                    </SheetHeader>
                    <BookSearch epub={epub} chapterOf={chapterOf} onSelect={goToResult} />
                </SheetContent>
            </Sheet>
        </div>
    );
}

function TocList({ items, current, onSelect }: {
    items: Epub['toc'];
    current: string;
    onSelect: (href: string) => void;
}) {
    return (
        <ul>
            {items.map((item, i) => (
                <li key={i}>
                    <button
                        type="button"
                        disabled={!item.href}
                        aria-current={item.label.trim() === current ? 'location' : undefined}
                        className="w-full rounded-md px-2 py-2 text-left text-sm hover:bg-accent disabled:hover:bg-transparent aria-[current]:font-semibold"
                        onClick={() => onSelect(item.href)}
                    >
                        {item.label}
                    </button>
                    {!!item.subitems?.length && (
                        <div className="pl-4"><TocList items={item.subitems} current={current} onSelect={onSelect} /></div>
                    )}
                </li>
            ))}
        </ul>
    );
}

function BookSearch({ epub, chapterOf, onSelect }: {
    epub: Epub;
    chapterOf: (index: number) => string;
    onSelect: (result: SearchResult) => void;
}) {
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<SearchResult[]>([]);
    const [status, setStatus] = useState('');

    useEffect(() => {
        let cancelled = false;
        setResults([]);
        setStatus('');
        if (query.trim().length < 2) return;
        const run = async () => {
            setStatus('Searching…');
            const found: SearchResult[] = [];
            for (const [index, section] of (epub.sections ?? []).entries()) {
                if (!section || section.linear === 'no') continue;
                const doc: Document = await section.createDocument();
                if (cancelled) return;
                found.push(...findMatches(doc, query, index));
                if (found.length > MAX_RESULTS) break;
            }
            setResults(found.slice(0, MAX_RESULTS));
            setStatus(found.length > MAX_RESULTS
                ? `Showing the first ${MAX_RESULTS} results`
                : found.length === 0 ? 'No results found' : `${found.length} result${found.length === 1 ? '' : 's'}`);
        };
        const timeout = setTimeout(() => run().catch(() => {
            if (!cancelled) setStatus('This book could not be searched.');
        }), 300);
        return () => {
            cancelled = true;
            clearTimeout(timeout);
        };
    }, [epub, query]);

    return (
        <>
            <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search in book..."
                aria-label="Search in book"
            />
            <p role="status" className="text-sm text-muted-foreground">{status}</p>
            <ul className="-mx-2 min-h-0 overflow-y-auto">
                {results.map((result) => (
                    <li key={`${result.index}-${result.start}`}>
                        <button
                            type="button"
                            className="w-full rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
                            onClick={() => onSelect(result)}
                        >
                            <span className="block text-xs text-muted-foreground">{chapterOf(result.index)}</span>
                            {result.before}<mark className="rounded-sm bg-amber-300 text-black">{result.match}</mark>{result.after}
                        </button>
                    </li>
                ))}
            </ul>
        </>
    );
}

function SettingsPanel({ settings, change }: { settings: Settings; change: (changes: Partial<Settings>) => void }) {
    const { fontSize, lineSpacing, justify, hyphenate, flow } = settings;
    return (
        <div className="space-y-4 text-sm">
            <Stepper label="Font size" value={`${fontSize}px`} step={(d) => change({ fontSize: clamp(fontSize + d, 12, 32) })} />
            <Stepper
                label="Line spacing"
                value={lineSpacing.toFixed(1)}
                step={(d) => change({ lineSpacing: clamp(Math.round(lineSpacing * 10 + d) / 10, 1, 2) })}
            />
            <Choice label="Alignment">
                <Option active={justify} onClick={() => change({ justify: true })}>Justified</Option>
                <Option active={!justify} onClick={() => change({ justify: false })}>Left</Option>
            </Choice>
            <Choice label="Layout">
                <Option active={flow === 'paginated'} onClick={() => change({ flow: 'paginated' })}>Pages</Option>
                <Option active={flow === 'scrolled'} onClick={() => change({ flow: 'scrolled' })}>Scroll</Option>
            </Choice>
            <Choice label="Hyphenation">
                <Option active={hyphenate} onClick={() => change({ hyphenate: true })}>On</Option>
                <Option active={!hyphenate} onClick={() => change({ hyphenate: false })}>Off</Option>
            </Choice>
        </div>
    );
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function Choice({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div role="group" aria-label={label} className="flex items-center justify-between gap-2">
            <span>{label}</span>
            <div className="flex items-center gap-1">{children}</div>
        </div>
    );
}

function Option({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <Button size="sm" variant={active ? 'default' : 'outline'} aria-pressed={active} onClick={onClick}>
            {children}
        </Button>
    );
}

function Stepper({ label, value, step }: { label: string; value: string; step: (direction: 1 | -1) => void }) {
    return (
        <Choice label={label}>
            <Button size="icon-sm" variant="outline" aria-label={`Decrease ${label.toLowerCase()}`} onClick={() => step(-1)}>−</Button>
            <span aria-live="polite" className="min-w-12 text-center">{value}</span>
            <Button size="icon-sm" variant="outline" aria-label={`Increase ${label.toLowerCase()}`} onClick={() => step(1)}>+</Button>
        </Choice>
    );
}
