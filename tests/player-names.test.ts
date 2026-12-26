import { describe, expect, it } from 'vitest';
import { cleanPlayerName } from '@/lib/playerNames';

describe('player names', () => {
    it.each([
        ['  Mossy \t Stoat ', 'Mossy Stoat'],
        ['Vap\u200b0r1ze', 'Vap0r1ze'],
        ['\u202eevil', 'evil'],
        ['\u3164 \u200d', ''],
        ['Zoë 猫', 'Zoë 猫'],
    ])('cleans %j', (name, cleaned) => {
        expect(cleanPlayerName(name)).toBe(cleaned);
    });
});
