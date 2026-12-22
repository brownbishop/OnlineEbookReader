const FALLBACK = 'Something went wrong. Please try again.';

export function errorMessage(status: number, contentType: string | null, body: string): string {
    if (status === 413) return 'File is too large. Maximum size is 100 MB.';
    if (status < 500 && contentType?.startsWith('text/plain') && body) return body;
    return FALLBACK;
}

export const OFFLINE_MESSAGE = 'Could not reach the server. Check your connection and try again.';

/** fetch that throws an Error with a message fit to show to the reader. */
export async function request(path: string, init?: RequestInit): Promise<Response> {
    let response: Response;
    try {
        response = await fetch(path, init);
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
        throw new Error(OFFLINE_MESSAGE);
    }
    if (!response.ok) {
        throw Object.assign(
            new Error(errorMessage(response.status, response.headers.get('Content-Type'), await response.text())),
            { status: response.status },
        );
    }
    return response;
}
