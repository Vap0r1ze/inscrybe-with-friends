import { randomBytes } from 'crypto';

// No 0/O or 1/I, so codes survive being read out loud
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomCode(length: number) {
    return Array.from(randomBytes(length), b => CODE_CHARS[b % CODE_CHARS.length]).join('');
}
