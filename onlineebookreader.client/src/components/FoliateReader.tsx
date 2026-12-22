import { useEffect, useState } from 'react';
import { loadEPUB, type Book as Epub } from 'react-ebookjs';
import { Link, Navigate, useSearchParams } from 'react-router-dom';

import { ReaderView } from '@/components/ReaderView';
import { Button } from '@/components/ui/button';
import { rememberLastRead } from '@/lib/lastRead';
import { useAppState, type Book } from '@/lib/store';

/** Loads the book named in the URL, so opening a link or refreshing the page works. */
function BookLoader({ bookId }: { bookId: number }) {
    const authFetch = useAppState((state) => state.authFetch);
    const [loaded, setLoaded] = useState<{ book: Book; epub: Epub } | null>(null);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        const load = async () => {
            setError('');
            const [book, file] = await Promise.all([
                authFetch(`/api/books/${bookId}`, { signal }).then((r) => r.json() as Promise<Book>),
                authFetch(`/api/books/download/${bookId}`, { signal }).then((r) => r.blob()),
            ]);
            const epub = await loadEPUB(file).catch((cause) => {
                throw new Error('This book could not be opened. The file may be damaged.', { cause });
            });
            if (signal.aborted) return;
            rememberLastRead(bookId);
            setLoaded({ book, epub });
        };
        load().catch((error) => {
            if (!signal.aborted) setError(error.message);
        });
        return () => controller.abort();
    }, [authFetch, bookId, attempt]);

    if (loaded) return <ReaderView book={loaded.book} epub={loaded.epub} />;

    return (
        <main className="flex h-dvh flex-col items-center justify-center gap-4 p-8 text-center">
            {error ? (
                <>
                    <p role="alert">{error}</p>
                    <div className="flex gap-3">
                        <Button onClick={() => setAttempt(attempt + 1)}>Try again</Button>
                        <Button variant="outline" asChild>
                            <Link to="/library">Back to library</Link>
                        </Button>
                    </div>
                </>
            ) : (
                <p role="status" className="text-muted-foreground">Opening your book…</p>
            )}
        </main>
    );
}

export default function FoliateReader() {
    const [searchParams] = useSearchParams();
    const bookId = Number(searchParams.get('bookId'));
    if (!Number.isInteger(bookId) || bookId <= 0) return <Navigate to="/library" replace />;
    return <BookLoader key={bookId} bookId={bookId} />;
}
