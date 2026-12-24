import { create } from 'zustand';
import { errorMessage, OFFLINE_MESSAGE, request } from '@/lib/api';
import { plainText } from '@/lib/plainText';

export interface Book {
    id: number;
    title: string;
    author: string;
    description: string;
    hasCover: boolean;
    progress: number;
}

type Theme = 'light' | 'dark';

interface AppState {
    // Auth state
    token: string;
    currentUser: string;
    sessionExpired: boolean;
    signIn: (token: string, user: string) => void;
    logout: () => void;

    // Theme state
    theme: Theme;
    toggleTheme: () => void;

    // Books state
    books: Book[];
    isLoading: boolean;
    error: string | null;

    // Async actions
    authFetch: (path: string, init?: RequestInit) => Promise<Response>;
    fetchBooks: () => Promise<void>;
    syncBookProgress: (id: number, progress: number) => Promise<void>;
    uploadBook: (file: File, onProgress: (percent: number) => void) => Promise<void>;
    deleteBook: (id: number) => Promise<void>;
}

function applyTheme(theme: Theme) {
    document.documentElement.classList.toggle('dark', theme === 'dark');
}

// The device's setting applies until the reader picks a theme here
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
function currentTheme(): Theme {
    const chosen = localStorage.getItem('theme');
    if (chosen === 'dark' || chosen === 'light') return chosen;
    return systemDark.matches ? 'dark' : 'light';
}
applyTheme(currentTheme());

// Progress saves run in order, and the library waits for the last one before it reloads
let lastSave: Promise<unknown> = Promise.resolve();

export const useAppState = create<AppState>()((set, get) => {
    const clearSession = (sessionExpired: boolean) => {
        localStorage.removeItem('authToken');
        localStorage.removeItem('currentUser');
        set({ token: '', currentUser: '', books: [], error: null, sessionExpired });
    };

    return {
        // Auth state
        token: localStorage.getItem('authToken') ?? '',
        currentUser: localStorage.getItem('currentUser') ?? '',
        sessionExpired: false,
        signIn: (token, user) => {
            localStorage.setItem('authToken', token);
            localStorage.setItem('currentUser', user);
            set({ token, currentUser: user, sessionExpired: false });
        },
        logout: () => clearSession(false),

        // Theme state
        theme: currentTheme(),
        toggleTheme: () => {
            const theme = get().theme === 'light' ? 'dark' : 'light';
            localStorage.setItem('theme', theme);
            applyTheme(theme);
            set({ theme });
        },

        // Books state
        books: [],
        isLoading: false,
        error: null,

        // Async actions
        authFetch: async (path, init) => {
            const { token } = get();
            const headers = new Headers(init?.headers);
            headers.set('Authorization', `Bearer ${token}`);
            try {
                return await request(path, { ...init, headers });
            } catch (error) {
                // Ignore a late 401 from a session that has already been replaced
                if ((error as { status?: number }).status === 401 && get().token === token) clearSession(true);
                throw error;
            }
        },

        fetchBooks: async () => {
            set({ isLoading: true, error: null });
            try {
                await lastSave;
                const response = await get().authFetch('/api/books');
                const books: Book[] = await response.json();
                set({
                    books: books.map((book) => ({ ...book, description: plainText(book.description) })),
                    isLoading: false,
                });
            } catch (error) {
                set({ error: (error as Error).message, isLoading: false });
            }
        },

        syncBookProgress: (id, progress) => {
            const save = lastSave.then(async () => {
                await get().authFetch(`/api/books/${id}/progress`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ progress }),
                    keepalive: true, // finish even if the tab is being closed
                });
            });
            lastSave = save.catch(() => undefined);
            return save;
        },

        // XMLHttpRequest because fetch cannot report upload progress
        uploadBook: (file, onProgress) => new Promise((resolve, reject) => {
            const { token } = get();
            const formData = new FormData();
            formData.append('file', file);

            const xhr = new XMLHttpRequest();
            xhr.open('POST', '/api/books/Upload');
            xhr.setRequestHeader('Authorization', `Bearer ${token}`);
            xhr.upload.onprogress = (e) => {
                if (e.lengthComputable) onProgress(Math.floor((e.loaded / e.total) * 100));
            };
            xhr.onerror = () => reject(new Error(OFFLINE_MESSAGE));
            xhr.onload = () => {
                if (xhr.status >= 200 && xhr.status < 300) return resolve();
                if (xhr.status === 401 && get().token === token) clearSession(true);
                reject(new Error(errorMessage(xhr.status, xhr.getResponseHeader('Content-Type'), xhr.responseText)));
            };
            xhr.send(formData);
        }),

        deleteBook: async (id) => {
            await get().authFetch(`/api/books/${id}`, { method: 'DELETE' });
            set((state) => ({ books: state.books.filter((book) => book.id !== id) }));
        },
    };
});

systemDark.addEventListener('change', () => {
    const theme = currentTheme();
    applyTheme(theme);
    useAppState.setState({ theme });
});
