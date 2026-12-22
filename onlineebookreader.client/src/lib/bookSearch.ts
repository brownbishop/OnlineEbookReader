const CONTEXT = 40;
export const MAX_RESULTS = 200;

export interface SearchResult {
    index: number;
    start: number;
    length: number;
    before: string;
    match: string;
    after: string;
}

function textNodes(doc: Document): Text[] {
    const root = doc.body ?? doc.documentElement;
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, (node) =>
        node.parentElement?.closest('script, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    return nodes;
}

export function findMatches(doc: Document, query: string, index: number): SearchResult[] {
    const text = textNodes(doc).map((node) => node.data).join('');
    const pattern = query.trim().split(/\s+/)
        .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
    if (!pattern) return [];
    return Array.from(text.matchAll(new RegExp(pattern, 'giu')), (found) => {
        const start = found.index;
        const end = start + found[0].length;
        return {
            index,
            start,
            length: found[0].length,
            before: (start > CONTEXT ? '…' : '') + text.slice(Math.max(0, start - CONTEXT), start),
            match: found[0],
            after: text.slice(end, end + CONTEXT) + (end + CONTEXT < text.length ? '…' : ''),
        };
    });
}

/** Turns a match back into a range in the displayed copy of the same section. */
export function matchRange(doc: Document, { start, length }: Pick<SearchResult, 'start' | 'length'>): Range {
    const range = doc.createRange();
    let offset = 0;
    let started = false;
    for (const node of textNodes(doc)) {
        const next = offset + node.data.length;
        if (!started && start < next) {
            range.setStart(node, start - offset);
            started = true;
        }
        if (started && start + length <= next) {
            range.setEnd(node, start + length - offset);
            break;
        }
        offset = next;
    }
    return range;
}
