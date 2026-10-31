// Ambient module declaration so TypeScript accepts the untyped foliate-js import.
// Importing view.js also registers the <foliate-view> custom element.
declare module 'foliate-js/view.js' {
    export const makeBook: (file: string | Blob | File) => Promise<import('./types').FoliateBook>;
    export class ResponseError extends Error {}
    export class NotFoundError extends Error {}
    export class UnsupportedTypeError extends Error {}
}
