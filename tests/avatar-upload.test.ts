import { describe, expect, it } from 'vitest';
import { isUploadedAvatar } from '@/lib/avatars';

const png = (bytes: number[]) => `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...bytes]).toString('base64')}`;

describe('uploaded avatars', () => {
    it('accepts a PNG data URL', () => {
        expect(isUploadedAvatar(png([0, 0, 0, 13]))).toBe(true);
    });

    it('rejects links, other file types and huge pictures', () => {
        expect(isUploadedAvatar('https://cdn.discordapp.com/embed/avatars/0.png')).toBe(false);
        expect(isUploadedAvatar('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
        expect(isUploadedAvatar(`data:image/png;base64,${Buffer.from('<script>').toString('base64')}`)).toBe(false);
        expect(isUploadedAvatar(png(Array(100_000).fill(0)))).toBe(false);
    });
});
