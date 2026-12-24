import { expect, test } from 'vitest';
import { plainText } from './plainText';

test('descriptions lose their markup but keep their words', () => {
    expect(plainText('<p>A <b>quiet</b>, short novel.</p><p>Salt &amp; stone.<br/>Second line</p>'))
        .toBe('A quiet, short novel. Salt & stone. Second line');
    expect(plainText('Plain text, where 1 < 2.')).toBe('Plain text, where 1 < 2.');
    expect(plainText('')).toBe('');
});
