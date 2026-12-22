import { useEffect, useMemo, useState } from 'react';
import { useAppState, type Book } from '@/lib/store';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useNavigate } from 'react-router-dom';
import { Navbar } from '@/components/Navbar';
import { lastReadBookId } from '@/lib/lastRead';
import { Trash2 } from 'lucide-react';

const isReading = (book: Book) => book.progress > 0 && book.progress < 100;
const isCompleted = (book: Book) => book.progress >= 100;

const sorters = {
    recent: { label: 'Recently added', compare: (a: Book, b: Book) => b.id - a.id },
    title: { label: 'Title', compare: (a: Book, b: Book) => a.title.localeCompare(b.title) },
    author: { label: 'Author', compare: (a: Book, b: Book) => a.author.localeCompare(b.author) },
    progress: { label: 'Progress', compare: (a: Book, b: Book) => b.progress - a.progress },
};

// Covers need the auth header, so they are fetched rather than linked to
function BookCover({ book }: { book: Book }) {
    const authFetch = useAppState((state) => state.authFetch);
    const [url, setUrl] = useState('');

    useEffect(() => {
        if (!book.hasCover) return;
        const controller = new AbortController();
        let objectUrl = '';
        authFetch(`/api/books/downloadcover/${book.id}`, { signal: controller.signal })
            .then((response) => response.blob())
            .then((blob) => {
                if (controller.signal.aborted) return;
                objectUrl = URL.createObjectURL(blob);
                setUrl(objectUrl);
            })
            .catch(() => undefined); // the placeholder stays
        return () => {
            controller.abort();
            URL.revokeObjectURL(objectUrl);
        };
    }, [authFetch, book.id, book.hasCover]);

    return (
        <div className="h-56 overflow-hidden bg-muted">
            {url ? (
                <img src={url} alt="" className="h-full w-full object-contain" />
            ) : (
                <div className="flex h-full items-center justify-center bg-gradient-to-br from-primary/10 to-primary/5 px-4 text-center text-sm text-muted-foreground">
                    {book.hasCover ? '' : 'No Cover Available'}
                </div>
            )}
        </div>
    );
}

export default function BookLibrary() {
    const navigate = useNavigate();
    const { books, isLoading, error, fetchBooks, deleteBook } = useAppState();

    const [searchQuery, setSearchQuery] = useState('');
    const [filterBy, setFilterBy] = useState<'all' | 'reading' | 'completed'>('all');
    const [sortBy, setSortBy] = useState<keyof typeof sorters>('recent');
    const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState('');

    useEffect(() => {
        fetchBooks();
    }, [fetchBooks]);

    // Filter, search and sort books
    const filteredBooks = useMemo(() => {
        const searchLower = searchQuery.trim().toLowerCase();
        return books
            .filter((book) =>
                [book.title, book.author, book.description].some((text) => text.toLowerCase().includes(searchLower))
                && (filterBy === 'all' || (filterBy === 'reading' ? isReading(book) : isCompleted(book))))
            .sort(sorters[sortBy].compare);
    }, [books, searchQuery, filterBy, sortBy]);

    const readBook = (book: Book) => navigate(`/reader?bookId=${book.id}`);

    const handleDeleteBook = async (bookId: number) => {
        setDeleteError('');
        setIsDeleting(true);
        try {
            await deleteBook(bookId);
            setDeleteConfirm(null);
        } catch (error) {
            setDeleteError(`The book was not deleted. ${(error as Error).message}`);
        } finally {
            setIsDeleting(false);
        }
    };

    if (books.length === 0) {
        return (
            <>
                <Navbar />
                <main className="flex min-h-[calc(100vh-4rem)] items-center justify-center p-4">
                    {error ? (
                        <Card className="w-full max-w-md">
                            <CardHeader>
                                <CardTitle>Your library could not be loaded</CardTitle>
                                <CardDescription role="alert">{error}</CardDescription>
                            </CardHeader>
                            <CardFooter>
                                <Button onClick={() => fetchBooks()}>Try again</Button>
                            </CardFooter>
                        </Card>
                    ) : isLoading ? (
                        <p role="status" className="text-lg text-muted-foreground">Loading your books...</p>
                    ) : (
                        <Card className="w-full max-w-md">
                            <CardHeader>
                                <CardTitle>Your library is empty</CardTitle>
                                <CardDescription>
                                    You haven't uploaded any books yet. Start by uploading your first ebook!
                                </CardDescription>
                            </CardHeader>
                            <CardFooter>
                                <Button onClick={() => navigate('/upload')} className="w-full">
                                    Upload a Book
                                </Button>
                            </CardFooter>
                        </Card>
                    )}
                </main>
            </>
        );
    }

    const lastRead = books.find((book) => book.id === lastReadBookId() && isReading(book));

    return (
        <>
            <Navbar />
            <main className="min-h-screen bg-background p-4 md:p-8">
                <div className="max-w-7xl mx-auto">
                    <div className="mb-8">
                        <h1 className="text-4xl font-bold mb-2">My Books</h1>
                        <p className="text-muted-foreground">
                            You have {books.length} book{books.length !== 1 ? 's' : ''} in your library
                        </p>
                    </div>

                    {(error || deleteError) && (
                        <p role="alert" className="mb-6 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
                            {deleteError || error}
                        </p>
                    )}

                    {lastRead && (
                        <section aria-label="Continue reading" className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-muted p-4">
                            <div className="min-w-0">
                                <p className="text-sm text-muted-foreground">Pick up where you left off</p>
                                <p className="truncate font-semibold">{lastRead.title}</p>
                            </div>
                            <Button onClick={() => readBook(lastRead)}>
                                Continue at {Math.floor(lastRead.progress)}%
                            </Button>
                        </section>
                    )}

                    {/* Search and Filter Section */}
                    <div className="mb-8 space-y-4">
                        <div className="flex flex-col sm:flex-row gap-4">
                            <div className="flex-1">
                                <Input
                                    type="search"
                                    aria-label="Search your library"
                                    placeholder="Search by title, author, or description..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    className="w-full"
                                />
                            </div>
                            <Button
                                onClick={() => navigate('/upload')}
                                className="whitespace-nowrap"
                            >
                                + Upload Book
                            </Button>
                        </div>

                        {/* Filter Tabs */}
                        <div className="flex gap-2 flex-wrap">
                            <Button
                                aria-pressed={filterBy === 'all'}
                                variant={filterBy === 'all' ? 'default' : 'outline'}
                                onClick={() => setFilterBy('all')}
                                size="sm"
                            >
                                All Books {books.length > 0 && `(${books.length})`}
                            </Button>
                            <Button
                                aria-pressed={filterBy === 'reading'}
                                variant={filterBy === 'reading' ? 'default' : 'outline'}
                                onClick={() => setFilterBy('reading')}
                                size="sm"
                            >
                                Currently Reading (
                                {books.filter(isReading).length}
                                )
                            </Button>
                            <Button
                                aria-pressed={filterBy === 'completed'}
                                variant={filterBy === 'completed' ? 'default' : 'outline'}
                                onClick={() => setFilterBy('completed')}
                                size="sm"
                            >
                                Completed (
                                {books.filter(isCompleted).length}
                                )
                            </Button>
                            <label className="flex items-center gap-2 text-sm sm:ml-auto">
                                Sort by
                                <select
                                    value={sortBy}
                                    onChange={(e) => setSortBy(e.target.value as keyof typeof sorters)}
                                    className="h-8 rounded-md border border-input bg-background px-2"
                                >
                                    {Object.entries(sorters).map(([key, { label }]) => (
                                        <option key={key} value={key}>{label}</option>
                                    ))}
                                </select>
                            </label>
                        </div>

                        {/* Search Results Info */}
                        {searchQuery && (
                            <div role="status" className="text-sm text-muted-foreground">
                                Found {filteredBooks.length} book{filteredBooks.length !== 1 ? 's' : ''} matching "{searchQuery}"
                            </div>
                        )}
                    </div>

                    {/* No results state */}
                    {filteredBooks.length === 0 ? (
                        <div className="flex items-center justify-center py-16">
                            <Card className="w-full max-w-md">
                                <CardHeader>
                                    <CardTitle>No Books Found</CardTitle>
                                    <CardDescription>
                                        {searchQuery
                                            ? `No books match your search: "${searchQuery}"`
                                            : 'No books match your filter criteria'}
                                    </CardDescription>
                                </CardHeader>
                                <CardFooter>
                                    <Button
                                        onClick={() => {
                                            setSearchQuery('');
                                            setFilterBy('all');
                                        }}
                                        variant="outline"
                                        className="w-full"
                                    >
                                        Clear Filters
                                    </Button>
                                </CardFooter>
                            </Card>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                            {filteredBooks.map((book) => (
                                <Card key={book.id} className="flex flex-col overflow-hidden pt-0 hover:shadow-lg transition-shadow">
                                    <BookCover book={book} />

                                    {/* Book Info */}
                                    <CardHeader className="flex-1">
                                        <CardTitle className="line-clamp-2 text-lg">{book.title}</CardTitle>
                                        <CardDescription className="line-clamp-1">
                                            {book.author || 'Unknown Author'}
                                        </CardDescription>
                                    </CardHeader>

                                    {/* Book Description */}
                                    <CardContent className="flex-1">
                                        <p className="text-sm text-muted-foreground line-clamp-3">
                                            {book.description || 'No description available'}
                                        </p>
                                    </CardContent>

                                    {/* Progress Bar and Actions */}
                                    <CardFooter className="flex flex-col gap-3">
                                        {book.progress > 0 && (
                                            <div className="w-full">
                                                <div className="flex justify-between items-center mb-2">
                                                    <span className="text-xs text-muted-foreground">Progress</span>
                                                    <span className="text-xs font-semibold">{Math.floor(book.progress)}%</span>
                                                </div>
                                                <div className="w-full bg-amber-200 dark:bg-amber-900 rounded-full h-2">
                                                    <div
                                                        className="bg-amber-700 rounded-full h-2 transition-all"
                                                        style={{
                                                            width: `${book.progress}%`,
                                                        }}
                                                    />
                                                </div>
                                            </div>
                                        )}
                                        {deleteConfirm === book.id ? (
                                            <div className="w-full space-y-2">
                                                <p className="text-sm font-medium text-destructive">Delete this book?</p>
                                                <div className="flex gap-2">
                                                    <Button
                                                        variant="destructive"
                                                        size="sm"
                                                        className="flex-1"
                                                        disabled={isDeleting}
                                                        onClick={() => handleDeleteBook(book.id)}
                                                    >
                                                        Delete
                                                    </Button>
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        className="flex-1"
                                                        onClick={() => setDeleteConfirm(null)}
                                                    >
                                                        Cancel
                                                    </Button>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="flex w-full gap-2">
                                                <Button
                                                    onClick={() => readBook(book)}
                                                    className="flex-1"
                                                >
                                                    {isCompleted(book) ? 'Read Again' : book.progress > 0 ? 'Continue Reading' : 'Start Reading'}
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    aria-label={`Delete ${book.title}`}
                                                    className="text-destructive hover:text-destructive hover:bg-destructive/10"
                                                    onClick={() => setDeleteConfirm(book.id)}
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </Button>
                                            </div>
                                        )}
                                    </CardFooter>
                                </Card>
                            ))}
                        </div>
                    )}
                </div>
            </main>
        </>
    );
}
