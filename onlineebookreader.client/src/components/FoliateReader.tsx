import { useAppState } from '@/lib/store';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Moon, Sun } from 'lucide-react';
import { debounce } from 'lodash';
import { FoliateView, type FoliateViewHandle } from '@/components/foliate/FoliateView';
import type { FoliateBook, FoliateRelocateDetail, FoliateSearchExcerpt, FoliateTOCItem } from '@/lib/foliate/types';

const SUPPORTED_FORMATS = '.epub,.epub3,.mobi,.azw,.azw3,.fb2,.fbz,.cbz';

// Titles can be plain strings or language maps like { en: '...', fr: '...' }
const formatTitle = (title?: string | Record<string, string>) =>
    !title ? '' : typeof title === 'string' ? title : Object.values(title)[0] ?? '';

function FoliateReader() {
    const [searchParams] = useSearchParams();
    const { books, token, syncBookProgress, theme, toggleTheme } = useAppState();

    const viewRef = useRef<FoliateViewHandle>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [file, setFile] = useState<File | null>(null);
    const [book, setBook] = useState<FoliateBook | null>(null);
    const [initialLocation, setInitialLocation] = useState<number | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Reader settings
    const [fontSize, setFontSize] = useState(16);
    const [lineSpacing, setLineSpacing] = useState(1.5);
    const [justify, setJustify] = useState(true);
    const [hyphenate, setHyphenate] = useState(true);
    const [flow, setFlow] = useState<"paginated" | "scrolled">("paginated");
    const [progress, setProgress] = useState(0);
    const [chapter, setChapter] = useState('');
    const [showSearch, setShowSearch] = useState(false);
    const [showTOC, setShowTOC] = useState(false);

    const bookId: string = searchParams.get('bookId') || "";

    // Theme-based colors
    const bgPrimary = () => theme === 'dark' ? 'bg-zinc-900' : 'bg-white';
    const bgSecondary = () => theme === 'dark' ? 'bg-zinc-800' : 'bg-gray-100';
    const bgTertiary = () => theme === 'dark' ? 'bg-zinc-900' : 'bg-gray-50';
    const textPrimary = () => theme === 'dark' ? 'text-white' : 'text-black';
    const textSecondary = () => theme === 'dark' ? 'text-zinc-400' : 'text-gray-600';
    const borderColor = () => theme === 'dark' ? 'border-zinc-700' : 'border-gray-300';
    const bgSearchBox = () => theme === 'dark' ? 'bg-zinc-800' : 'bg-gray-200';
    const bgTOCBox = () => theme === 'dark' ? 'bg-zinc-800' : 'bg-gray-100';
    const bgNavBar = () => theme === 'dark' ? 'bg-zinc-800' : 'bg-gray-100';
    const bgSlider = () => theme === 'dark' ? 'bg-zinc-700' : 'bg-gray-300';

    // Fetch the book with authentication if bookId is provided
    useEffect(() => {
        if (!bookId || !token) return;

        const fetchBook = async () => {
            setIsLoading(true);
            setError(null);
            try {
                const id = parseInt(bookId);
                const storedBook = books.find(b => b.id === id);
                setInitialLocation(storedBook ? Number(storedBook.progress) / 100 : null);

                const response = await fetch(`/api/books/download/${bookId}`, {
                    method: 'GET',
                    headers: {
                        'Authorization': `Bearer ${token}`,
                    },
                });

                if (!response.ok) {
                    throw new Error(`Failed to fetch book: ${response.statusText}`);
                }

                // foliate-js detects the format from the file name, so wrap the blob in a named File
                const blob = await response.blob();
                const fileName = storedBook?.fileUrl.split('/').pop() || `book-${bookId}.epub`;
                setFile(new File([blob], fileName, { type: blob.type }));
            } catch (error) {
                console.error('Error fetching book:', error);
                setError(error instanceof Error ? error.message : 'Failed to fetch book');
            } finally {
                setIsLoading(false);
            }
        };

        fetchBook();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bookId, token]);

    // Persist progress to the server, at most once every 2s
    const syncProgress = useMemo(() => debounce((fraction: number) => {
        if (!bookId) return;
        syncBookProgress(parseInt(bookId), Math.round(fraction * 100))
            .catch(err => console.error(err));
    }, 2000), [bookId, syncBookProgress]);

    useEffect(() => () => syncProgress.flush(), [syncProgress]);

    const handleRelocate = (detail: FoliateRelocateDetail) => {
        setProgress(detail.fraction);
        setChapter(detail.tocItem?.label ?? '');
        syncProgress(detail.fraction);
    };

    const openLocalFile = (localFile: File | undefined) => {
        if (!localFile) return;
        setError(null);
        setInitialLocation(null);
        setFile(localFile);
    };

    const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
        openLocalFile(event.target.files?.[0]);
    };

    const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
        event.preventDefault();
    };

    const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        openLocalFile(event.dataTransfer.files?.[0]);
    };

    const triggerFileInput = () => {
        fileInputRef.current?.click();
    };

    return (
        <div className={`flex flex-col h-screen ${bgPrimary()} ${textPrimary()} px-0`}>
            {!file ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8">
                    {isLoading ? (
                        <p className={textSecondary()}>Loading book...</p>
                    ) : (
                        <div
                            className={`flex flex-col items-center justify-center p-8 border-2 border-dashed ${borderColor()} rounded-lg cursor-pointer transition-colors hover:border-indigo-500`}
                            onClick={triggerFileInput}
                            onDragOver={handleDragOver}
                            onDrop={handleDrop}
                        >
                            <h2 className="text-2xl font-semibold mb-2">Open a book</h2>
                            <p className={textSecondary()}>Click to browse or drag and drop an EPUB, MOBI, AZW3, FB2 or CBZ file here</p>
                            {error && <p className="mt-2 text-red-500">{error}</p>}
                            <input
                                type="file"
                                ref={fileInputRef}
                                onChange={handleFileUpload}
                                accept={SUPPORTED_FORMATS}
                                className="hidden"
                            />
                        </div>
                    )}
                </div>
            ) : (
                <>
                    <div className={`flex flex-wrap justify-center gap-3 mb-0 p-2 ${bgSecondary()}`}>
                        <div className="flex flex-col items-center gap-1">
                            <label className={`text-xs ${textSecondary()}`}>Font Size</label>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => setFontSize(Math.max(12, fontSize - 1))}
                                    className={`px-3 py-2 min-w-10 h-10 flex items-center justify-center ${bgTertiary()} rounded-lg border border-transparent transition-colors hover:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500`}
                                >
                                    A-
                                </button>
                                <span className="min-w-12 text-center text-sm">{fontSize}px</span>
                                <button
                                    onClick={() => setFontSize(Math.min(32, fontSize + 1))}
                                    className={`px-3 py-2 min-w-10 h-10 flex items-center justify-center ${bgTertiary()} rounded-lg border border-transparent transition-colors hover:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500`}
                                >
                                    A+
                                </button>
                            </div>
                        </div>

                        <div className="flex flex-col items-center gap-1">
                            <label className={`text-xs ${textSecondary()}`}>Line Spacing</label>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => setLineSpacing(Math.max(1.0, lineSpacing - 0.1))}
                                    className={`px-3 py-2 min-w-10 h-10 flex items-center justify-center ${bgTertiary()} rounded-lg border border-transparent transition-colors hover:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500`}
                                >
                                    -
                                </button>
                                <span className="min-w-12 text-center text-sm">{lineSpacing.toFixed(1)}</span>
                                <button
                                    onClick={() => setLineSpacing(Math.min(2.0, lineSpacing + 0.1))}
                                    className={`px-3 py-2 min-w-10 h-10 flex items-center justify-center ${bgTertiary()} rounded-lg border border-transparent transition-colors hover:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500`}
                                >
                                    +
                                </button>
                            </div>
                        </div>

                        <div className="flex flex-col items-center gap-1">
                            <label className="text-xs text-amber-500">Text</label>
                            <div className="flex items-center gap-2">
                                <button
                                    title="Justified Text"
                                    className={`px-3 py-2 min-w-10 h-10 flex items-center justify-center rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-amber-500 ${justify ? 'bg-amber-600 text-white border-amber-600' : `${bgTertiary()} border-transparent hover:border-amber-500`
                                        }`}
                                    onClick={() => setJustify(true)}
                                >
                                    <span className="text-xl">⟷</span>
                                </button>
                                <button
                                    title="Left Aligned Text"
                                    className={`px-3 py-2 min-w-10 h-10 flex items-center justify-center rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-amber-500 ${!justify ? 'bg-amber-600 text-white border-amber-600' : `${bgTertiary()} border-transparent hover:border-amber-500`
                                        }`}
                                    onClick={() => setJustify(false)}
                                >
                                    <span className="text-xl">⟵</span>
                                </button>
                            </div>
                        </div>

                        <div className="flex flex-col items-center gap-1">
                            <label className="text-xs text-amber-500">Hyphenation</label>
                            <button
                                className={`px-3 py-2 min-w-10 h-10 flex items-center justify-center rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-amber-500 ${hyphenate ? 'bg-amber-600 text-white border-amber-600' : `${bgTertiary()} border-transparent hover:border-amber-500`
                                    }`}
                                onClick={() => setHyphenate(!hyphenate)}
                            >
                                {hyphenate ? 'On' : 'Off'}
                            </button>
                        </div>

                        <div className="flex flex-col items-center gap-1">
                            <label className="text-xs text-amber-500">View Mode</label>
                            <div className="flex items-center gap-2">
                                <button
                                    title="Paginated View"
                                    className={`px-3 py-2 min-w-10 h-10 flex items-center justify-center rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-amber-500 ${flow === 'paginated' ? 'bg-amber-600 text-white border-amber-600' : `${bgTertiary()} border-transparent hover:border-amber-500`
                                        }`}
                                    onClick={() => setFlow('paginated')}
                                >
                                    <span className="text-xl">⊞</span>
                                </button>
                                <button
                                    title="Scrolled View"
                                    className={`px-3 py-2 min-w-10 h-10 flex items-center justify-center rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-amber-500 ${flow === 'scrolled' ? 'bg-amber-600 text-white border-amber-600' : `${bgTertiary()} border-transparent hover:border-amber-500`
                                        }`}
                                    onClick={() => setFlow('scrolled')}
                                >
                                    <span className="text-xl">≡</span>
                                </button>
                            </div>
                        </div>

                        <div className="flex flex-col items-center gap-1">
                            <label className={`text-xs ${textSecondary()}`}>Search</label>
                            <button
                                title="Toggle Search"
                                className={`px-3 py-2 min-w-10 h-10 flex items-center justify-center rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 ${showSearch ? 'bg-indigo-600 text-white border-indigo-600' : `${bgTertiary()} border-transparent hover:border-indigo-500`
                                    }`}
                                onClick={() => {
                                    setShowSearch(!showSearch);
                                    if (showTOC) setShowTOC(false);
                                }}
                            >
                                <span className="text-xl">🔍</span>
                            </button>
                        </div>

                        <div className="flex flex-col items-center gap-0">
                            <label className="text-xs text-amber-500">Contents</label>
                            <button
                                title="Toggle Table of Contents"
                                className={`px-3 py-2 min-w-10 h-10 flex items-center justify-center rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-amber-500 ${showTOC ? 'bg-amber-600 text-white border-amber-600' : `${bgTertiary()} border-transparent hover:border-amber-500`
                                    }`}
                                onClick={() => {
                                    setShowTOC(!showTOC);
                                    if (showSearch) setShowSearch(false);
                                }}
                            >
                                <span className="text-xl">≡</span>
                            </button>
                        </div>

                        <div className="flex flex-col items-center gap-0">
                            <label className="text-xs text-amber-500">Theme</label>
                            <Button size="sm" variant="ghost" onClick={toggleTheme}>
                                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                            </Button>
                        </div>
                    </div>

                    <div className="flex-1 flex flex-col overflow-hidden">
                        {error && <div className="p-2 text-center text-red-500">{error}</div>}

                        {showSearch && (
                            <div className={`m-2 p-4 ${bgSearchBox()} rounded-lg flex flex-col gap-4`}>
                                <SearchPanel viewRef={viewRef} theme={theme} />
                            </div>
                        )}

                        {showTOC && book?.toc && (
                            <div className={`relative z-10 m-2 max-h-80 overflow-y-auto p-4 ${bgTOCBox()} rounded-lg shadow-lg`}>
                                <h3 className={`text-lg font-semibold mt-0 mb-4 pb-2 border-b ${borderColor()}`}>
                                    {formatTitle(book.metadata?.title) || 'Table of Contents'}
                                </h3>
                                <TableOfContents
                                    toc={book.toc}
                                    onSelect={href => {
                                        viewRef.current?.goTo(href);
                                        setShowTOC(false);
                                    }}
                                />
                            </div>
                        )}

                        <FoliateView
                            ref={viewRef}
                            file={file}
                            initialLocation={initialLocation}
                            flow={flow}
                            readerStyle={{ fontSize, lineSpacing, justify, hyphenate, theme }}
                            className="flex-1 min-h-0 w-full"
                            onBookLoaded={setBook}
                            onRelocate={handleRelocate}
                            onError={err => {
                                console.error('Error opening book:', err);
                                setError('Failed to open this book. The file may be corrupted or in an unsupported format.');
                            }}
                        />

                        <div className={`flex justify-center items-center gap-2 mt-0 mb-0 p-3 ${bgNavBar()} flex-shrink-0`}>
                            <button
                                onClick={() => viewRef.current?.goLeft()}
                                className={`px-4 py-2 ${bgTertiary()} rounded-lg border border-transparent transition-colors hover:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer text-sm flex-shrink-0`}
                            >
                                Previous Page
                            </button>
                            <div className="flex flex-col items-center flex-1 min-w-0">
                                <input
                                    type="range"
                                    min="0"
                                    max="1"
                                    step="0.001"
                                    value={progress}
                                    onChange={(e) => {
                                        const fraction = parseFloat(e.target.value);
                                        setProgress(fraction);
                                        viewRef.current?.goToFraction(fraction);
                                    }}
                                    className={`w-full h-2 mb-1 ${bgSlider()} rounded appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-amber-500 [&::-webkit-slider-thumb]:cursor-pointer [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-amber-500 [&::-moz-range-thumb]:cursor-pointer [&::-moz-range-thumb]:border-0`}
                                    title={`${Math.round(progress * 100)}%`}
                                />
                                <div className="text-xs opacity-80 truncate max-w-full">
                                    {Math.round(progress * 100)}%{chapter && ` · ${chapter}`}
                                </div>
                            </div>
                            <button
                                onClick={() => viewRef.current?.goRight()}
                                className={`px-4 py-2 ${bgTertiary()} rounded-lg border border-transparent transition-colors hover:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer text-sm flex-shrink-0`}
                            >
                                Next Page
                            </button>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

// Search panel: runs foliate-js' full-book search and lists the matches
interface SearchGroup {
    label: string;
    subitems: { cfi: string; excerpt: FoliateSearchExcerpt }[];
}

function SearchPanel({ viewRef, theme }: { viewRef: React.RefObject<FoliateViewHandle | null>; theme: 'light' | 'dark' }) {
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<SearchGroup[] | null>(null);
    const [searchProgress, setSearchProgress] = useState<number | null>(null);
    const searchIdRef = useRef(0);

    const bgBox = theme === 'dark' ? 'bg-zinc-900' : 'bg-white';
    const bgInput = theme === 'dark' ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-white border-gray-300 text-black';
    const borderClass = theme === 'dark' ? 'border-zinc-700' : 'border-gray-300';
    const hoverClass = theme === 'dark' ? 'hover:bg-zinc-700' : 'hover:bg-gray-100';

    // Clear highlights when the panel closes
    useEffect(() => () => {
        searchIdRef.current++;
        viewRef.current?.clearSearch();
    }, [viewRef]);

    const runSearch = async (e: React.FormEvent) => {
        e.preventDefault();
        const view = viewRef.current;
        const searchId = ++searchIdRef.current;
        if (!view || !query.trim()) {
            view?.clearSearch();
            setResults(null);
            return;
        }

        setResults([]);
        setSearchProgress(0);
        for await (const result of view.search(query.trim())) {
            if (searchId !== searchIdRef.current) return; // a newer search started
            if (result === 'done') break;
            if ('progress' in result) setSearchProgress(result.progress);
            else setResults(prev => [...(prev ?? []), result]);
        }
        setSearchProgress(null);
    };

    const total = results?.reduce((n, group) => n + group.subitems.length, 0) ?? 0;

    return (
        <>
            <form onSubmit={runSearch}>
                <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search in book and press Enter..."
                    className={`w-full px-4 py-3 text-base rounded border ${bgInput} focus:outline-none focus:ring-2 focus:ring-indigo-500`}
                />
            </form>
            {results && (
                <div className={`max-h-52 overflow-y-auto rounded ${bgBox}`}>
                    <div className={`px-4 py-2 font-bold border-b ${borderClass}`}>
                        {searchProgress !== null
                            ? `Searching... ${Math.round(searchProgress * 100)}% (${total} found)`
                            : total > 0 ? `Found ${total} result${total !== 1 ? 's' : ''}` : 'No results found'}
                    </div>
                    {results.map((group, groupIndex) => (
                        <div key={groupIndex}>
                            {group.label && <div className="px-4 pt-2 text-xs uppercase opacity-60">{group.label}</div>}
                            {group.subitems.map(({ cfi, excerpt }) => (
                                <div
                                    key={cfi}
                                    className={`px-4 py-2 border-b ${borderClass} last:border-b-0 cursor-pointer text-sm transition-colors ${hoverClass}`}
                                    onClick={() => viewRef.current?.goTo(cfi)}
                                >
                                    {excerpt.pre}<mark className="bg-amber-300 text-black">{excerpt.match}</mark>{excerpt.post}
                                </div>
                            ))}
                        </div>
                    ))}
                </div>
            )}
        </>
    );
}

// Table of Contents component to display the book's table of contents
function TableOfContents({ toc, onSelect }: { toc: FoliateTOCItem[]; onSelect: (href: string) => void }) {
    const renderTOCItems = (items: FoliateTOCItem[] | null | undefined) => {
        if (!items || items.length === 0) return null;

        return (
            <ul className="list-none m-0 p-0 pl-4 first:pl-0">
                {items.map((item, index) => (
                    <li key={index} className="mb-2">
                        <div
                            className="py-1 text-indigo-400 cursor-pointer transition-colors hover:text-indigo-300 hover:underline"
                            onClick={() => onSelect(item.href)}
                        >
                            {item.label}
                        </div>
                        {renderTOCItems(item.subitems)}
                    </li>
                ))}
            </ul>
        );
    };

    return (
        <div className="text-sm">
            {renderTOCItems(toc)}
        </div>
    );
}

export default FoliateReader;
