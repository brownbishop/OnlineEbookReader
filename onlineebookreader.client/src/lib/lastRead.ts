const KEY = 'lastReadBook';

export const lastReadBookId = () => Number(localStorage.getItem(KEY));
export const rememberLastRead = (id: number) => localStorage.setItem(KEY, String(id));
