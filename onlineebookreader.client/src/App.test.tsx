import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from './App';
import { useAppState } from './lib/store';

// The book renderer needs a real browser
vi.mock('foliate-js/view.js', () => ({}));
// Missing from jsdom, and read as soon as the store is imported
vi.hoisted(() => {
    window.matchMedia = () => Object.assign(new EventTarget(), { matches: true }) as unknown as MediaQueryList;
});

const book = { id: 7, title: 'The Old Mill', author: 'A. Writer', description: '', hasCover: false, progress: 0 };
const text = (body: string, status: number) => new Response(body, { status, headers: { 'Content-Type': 'text/plain' } });

function serve(routes: Record<string, () => Response>) {
    vi.stubGlobal('fetch', vi.fn(async (path: string) => routes[path]?.() ?? text('', 404)));
}

beforeEach(() => {
    localStorage.clear();
    useAppState.getState().logout();
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

async function fillLogin(password: string) {
    await userEvent.type(await screen.findByLabelText('Username'), 'ana');
    await userEvent.type(screen.getByLabelText('Password'), password);
    await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
}

test('a wrong password is explained on the login page', async () => {
    serve({ '/api/auth/login': () => text('incorrect username or password', 400) });
    window.history.pushState({}, '', '/login');
    render(<App />);
    await fillLogin('wrong');
    expect((await screen.findByRole('alert')).textContent).toBe('incorrect username or password');
    expect(window.location.pathname).toBe('/login');
});

test('a taken username is explained on the signup page', async () => {
    serve({ '/api/auth/signup': () => text('User already exists', 400) });
    window.history.pushState({}, '', '/signup');
    render(<App />);
    await userEvent.type(screen.getByLabelText('Username'), 'ana');
    await userEvent.type(screen.getByLabelText('Password'), 'Passw0rd!');
    await userEvent.type(screen.getByLabelText('Confirm Password'), 'Passw0rd!');
    await userEvent.click(screen.getByRole('button', { name: 'Sign Up' }));
    expect((await screen.findByRole('alert')).textContent).toBe('User already exists');
    expect(window.location.pathname).toBe('/signup');
});

test('a new account is signed in straight away', async () => {
    serve({ '/api/auth/signup': () => Response.json({ token: 'new' }), '/api/books': () => Response.json([book]) });
    window.history.pushState({}, '', '/signup');
    render(<App />);
    await userEvent.type(screen.getByLabelText('Username'), 'ana');
    await userEvent.type(screen.getByLabelText('Password'), 'Passw0rd!');
    await userEvent.type(screen.getByLabelText('Confirm Password'), 'Passw0rd!');
    await userEvent.click(screen.getByRole('button', { name: 'Sign Up' }));
    expect(await screen.findByText('The Old Mill')).toBeTruthy();
    expect(window.location.pathname).toBe('/library');
});

test('the device theme applies until another is chosen', async () => {
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    useAppState.getState().toggleTheme();
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem('theme')).toBe('light');
});

test('an expired session leads to login and then back to the library', async () => {
    let valid = false;
    serve({
        '/api/books': () => (valid ? Response.json([book]) : text('', 401)),
        '/api/auth/login': () => {
            valid = true;
            return Response.json({ token: 'new' });
        },
    });
    useAppState.getState().signIn('old', 'ana');
    window.history.pushState({}, '', '/library');
    render(<App />);
    expect(await screen.findByText(/session has expired/)).toBeTruthy();
    await fillLogin('Passw0rd!');
    expect(await screen.findByText('The Old Mill')).toBeTruthy();
    expect(window.location.pathname).toBe('/library');
    expect(screen.queryByText('0')).toBeNull();
});
