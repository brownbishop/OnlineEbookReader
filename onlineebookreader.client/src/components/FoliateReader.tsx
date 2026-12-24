import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { ReaderView } from '@/components/ReaderView';
import { Button } from '@/components/ui/button';
import { useAppState, type Book } from '@/lib/store';

const LOCAL_FORMATS = '.epub,.epub3,.mobi,.azw,.azw3,.fb2,.fbz,.cbz';

function Message({ children }: { children: ReactNode }) {
    return (
        <main className="flex h-dvh flex-col items-center justify-center gap-4 p-8 text-center">{children}</main>
    );
}

/** Loads the book named in the URL, so opening a link or refreshing the page works. */
function BookLoader({ bookId }: { bookId: number }) {
    const authFetch = useAppState((state) => state.authFetch);
    const [loaded, setLoaded] = useState<{ book: Book; file: File } | null>(null);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        const load = async () => {
            setError('');
            setLoaded(null);
            const [book, blob] = await Promise.all([
                authFetch(`/api/books/${bookId}`, { signal }).then((r) => r.json() as Promise<Book>),
                authFetch(`/api/books/download/${bookId}`, { signal }).then((r) => r.blob()),
            ]);
            // foliate-js looks at the file name; the library only holds EPUBs
            if (!signal.aborted) setLoaded({ book, file: new File([blob], 'book.epub') });
        };
        load().catch((error) => {
            if (!signal.aborted) setError(error.message);
        });
        return () => controller.abort();
    }, [authFetch, bookId, attempt]);

    if (error) {
        return (
            <Message>
                <p role="alert">{error}</p>
                <div className="flex gap-3">
                    <Button onClick={() => setAttempt(attempt + 1)}>Try again</Button>
                    <Button variant="outline" asChild>
                        <Link to="/library">Back to library</Link>
                    </Button>
                </div>
            </Message>
        );
    }
    if (loaded) return <ReaderView book={loaded.book} file={loaded.file} onError={setError} />;
    return <Message><p role="status" className="text-muted-foreground">Opening your book…</p></Message>;
}

/** Reads a file from this device without uploading it, so its position is not saved. */
function LocalBook() {
    const [file, setFile] = useState<File | null>(null);
    const [error, setError] = useState('');

    const open = (chosen?: File) => {
        if (!chosen) return;
        setError('');
        setFile(chosen);
    };
    const onError = (message: string) => {
        setFile(null);
        setError(message);
    };

    if (file) return <ReaderView file={file} onError={onError} />;
    return (
        <Message>
            <label
                className="flex cursor-pointer flex-col items-center rounded-lg border-2 border-dashed p-8 transition-colors hover:border-primary has-focus-visible:border-primary"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                    e.preventDefault();
                    open(e.dataTransfer.files[0]);
                }}
            >
                <span className="mb-2 text-2xl font-semibold">Open a book</span>
                <span className="text-muted-foreground">
                    Click to browse or drag and drop an EPUB, MOBI, AZW3, FB2 or CBZ file here
                </span>
                <input
                    type="file"
                    accept={LOCAL_FORMATS}
                    className="sr-only"
                    onChange={(e) => open(e.target.files?.[0])}
                />
            </label>
            {error && <p role="alert">{error}</p>}
            <Button variant="outline" asChild>
                <Link to="/library">Back to library</Link>
            </Button>
        </Message>
    );
}

export default function FoliateReader() {
    const [searchParams] = useSearchParams();
    const bookId = Number(searchParams.get('bookId'));
    if (!Number.isInteger(bookId) || bookId <= 0) return <LocalBook />;
    return <BookLoader key={bookId} bookId={bookId} />;
}
