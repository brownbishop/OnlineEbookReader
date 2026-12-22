import { BookOpen, LogOut, Moon, Sun, User } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { useAppState } from '@/lib/store';

export function ThemeToggle() {
    const { theme, toggleTheme } = useAppState();
    const label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
    return (
        <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={label} title={label}>
            {theme === 'dark' ? <Sun /> : <Moon />}
        </Button>
    );
}

export function Navbar() {
    const { currentUser, logout } = useAppState();

    return (
        <header className="sticky top-0 z-50 w-full border-b bg-background px-4 md:px-8">
            <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4">
                <Link to="/library" className="flex items-center gap-2 font-semibold">
                    <BookOpen className="size-6 shrink-0 text-amber-700 dark:text-amber-500" aria-hidden="true" />
                    <span className="sr-only sm:not-sr-only">Online Ebook Reader</span>
                </Link>
                <div className="flex min-w-0 items-center gap-3">
                    <ThemeToggle />
                    <div className="flex min-w-0 items-center gap-2 text-sm font-medium">
                        <User className="size-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{currentUser}</span>
                    </div>
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={logout}
                    >
                        <LogOut aria-hidden="true" />
                        Log out
                    </Button>
                </div>
            </div>
        </header>
    );
}
