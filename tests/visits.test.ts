import { describe, expect, it } from 'vitest';
import { getVisit } from '@/server/visits';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const visit = (path: string, headers: Record<string, string> = {}) =>
    getVisit(new URL(path, 'https://example.com'), new Headers({ host: 'example.com', 'user-agent': CHROME, ...headers }));

describe('getVisit', () => {
    it('keeps only the name of the site a visitor came from', () => {
        expect(visit('/', { referer: 'https://www.reddit.com/r/games?q=secret' })).toEqual({ page: '/', referrer: 'reddit.com' });
    });

    it('reads the ref tag, and leaves ids out of the page', () => {
        expect(visit('/play/vs/ABCDE?ref=discord')).toEqual({ page: '/play/vs', ref: 'discord' });
    });

    it('counts visits without a referrer, or with a broken one', () => {
        expect(visit('/')).toEqual({ page: '/' });
        expect(visit('/', { referer: 'nonsense' })).toEqual({ page: '/' });
    });

    it.each([
        ['a move between pages', { 'x-nextjs-data': '1' }],
        ['a prefetch', { 'sec-purpose': 'prefetch;prerender' }],
        ['a page opened from the site itself', { referer: 'https://example.com/play' }],
        ['a return from sign-in', { referer: 'https://discord.com/' }],
        ['a link preview', { 'user-agent': 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)' }],
        ['a search engine', { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }],
    ])('skips %s', (_, headers) => {
        expect(visit('/play', headers as Record<string, string>)).toBeNull();
    });
});
