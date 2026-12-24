/** The text of an EPUB description, which is often HTML. Parsing this way runs no scripts and loads nothing. */
export function plainText(html: string): string {
    // Paragraphs and line breaks would otherwise run into each other
    const spaced = html.replace(/<\/?(p|div|br|li|ul|ol|h[1-6]|blockquote)\b/gi, ' $&');
    const text = new DOMParser().parseFromString(spaced, 'text/html').body.textContent ?? '';
    return text.replace(/\s+/g, ' ').trim();
}
