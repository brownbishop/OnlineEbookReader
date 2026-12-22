import { expect, test } from 'vitest';
import { toPercent, toTarget } from './position';

const sections = [{ size: 300 }, { size: 50, linear: 'no' }, null, { size: 9000 }, { size: 700 }];

test('reopening a book lands on the same page, for every page', () => {
    for (const index of [0, 3, 4]) {
        for (const pages of [1, 2, 7, 60]) {
            for (let page = 0; page < pages; page++) {
                const target = toTarget(sections, toPercent(sections, index, page / pages, 1 / pages));
                // how foliate's paginator turns an anchor into a page
                expect([target.index, Math.round(target.anchor * (pages - 1))]).toEqual([index, page]);
            }
        }
    }
});

test('scrolled view restores the exact offset', () => {
    const target = toTarget(sections, toPercent(sections, 3, 0.25));
    expect(target.index).toBe(3);
    expect(target.anchor).toBeCloseTo(0.25, 4);
});

test('a finished book opens at its last page and an unread one at its first', () => {
    expect(toTarget(sections, 100)).toEqual({ index: 4, anchor: 1 });
    expect(toTarget(sections, 0)).toEqual({ index: 0, anchor: 0 });
});

test('a book without section sizes does not break', () => {
    expect(toPercent([null], 0, 0.5)).toBe(0);
    expect(toTarget([null], 40)).toEqual({ index: 0, anchor: 1 });
});
