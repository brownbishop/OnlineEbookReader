import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';

import { useAppState } from '@/lib/store';
import BookLibrary from '@/components/BookLibrary';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import FoliateReader from '@/components/FoliateReader';
import LandingPage from '@/components/LandingPage';
import Login from '@/components/Login';
import Signup from '@/components/Signup';
import UploadBook from '@/components/UploadBook';
import { Button } from '@/components/ui/button';

/** Sends signed-out visitors to the login page, which brings them back afterwards. */
function RequireAuth() {
    const token = useAppState((state) => state.token);
    const location = useLocation();
    if (!token) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
    return <Outlet />;
}

function NotFound() {
    return (
        <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center">
            <h1 className="text-2xl font-bold">Page not found</h1>
            <Button asChild>
                <Link to="/">Go to the home page</Link>
            </Button>
        </main>
    );
}

export default function App() {
    return (
        <ErrorBoundary>
            <BrowserRouter>
                <Routes>
                    <Route path="/" element={<LandingPage />} />
                    <Route path="/login" element={<Login />} />
                    <Route path="/signup" element={<Signup />} />
                    <Route element={<RequireAuth />}>
                        <Route path="/upload" element={<UploadBook />} />
                        <Route path="/library" element={<BookLibrary />} />
                        <Route path="/reader" element={<FoliateReader />} />
                    </Route>
                    <Route path="*" element={<NotFound />} />
                </Routes>
            </BrowserRouter>
        </ErrorBoundary>
    );
}
