import { expect, test } from 'vitest';
import { findMatches, matchRange } from './bookSearch';

const doc = new DOMParser().parseFromString(
    '<body><style>alice</style><p>Then Al<em>ice</em> fell.\n Where did (Alice)  fall?</p></body>', 'text/html');

test('finds matches across tags, with context, and maps them back to the page', () => {
    const matches = findMatches(doc, 'alice', 3);
    expect(matches.map((m) => m.match)).toEqual(['Alice', 'Alice']);
    expect(matches[0]).toMatchObject({ index: 3, before: 'Then ' });
    expect(matches.map((m) => matchRange(doc, m).toString())).toEqual(['Alice', 'Alice']);
});

test('treats punctuation literally and ignores differences in spacing', () => {
    expect(findMatches(doc, '(alice) fall?', 0)).toHaveLength(1);
    expect(findMatches(doc, ' ', 0)).toEqual([]);
});
