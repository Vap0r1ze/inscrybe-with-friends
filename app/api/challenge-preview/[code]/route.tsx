import { STARTER_AVATARS } from '@/lib/avatars';
import { getAvatar } from '@/server/avatar';
import { getChallengePreview } from '@/server/challenge-preview';
import { readFile } from 'fs/promises';
import { ImageResponse } from 'next/og';
import { NextRequest } from 'next/server';
import { basename, join } from 'path';

// Screen pixels per game pixel, as in public/previews/challenge.png
const PX = 6;
const px = (n: number) => n * PX;

/** The challenger's picture as a data URL, or null to draw their initial instead. */
async function loadAvatar(userId: string) {
    try {
        const url = await getAvatar(userId);
        if (url?.startsWith(STARTER_AVATARS))
            return `data:image/png;base64,${await readFile(join(process.cwd(), 'public/assets/avatars', basename(url)), 'base64')}`;
        if (!url?.startsWith('https://')) return null;
        // Animated avatars are GIFs, and Discord also serves their first frame as a PNG
        const response = await fetch(`${url.replace(/\.gif$/, '.png')}?size=256`, { signal: AbortSignal.timeout(3000) });
        if (!response.ok) return null;
        return `data:image/png;base64,${Buffer.from(await response.arrayBuffer()).toString('base64')}`;
    } catch (error) {
        console.error('Preview avatar failed:', error);
        return null;
    }
}

// The picture in a challenge link's preview: the challenger as a card, facing an empty slot
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
    const preview = await getChallengePreview((await params).code.toUpperCase());
    if (preview?.status !== 'open') return new Response('Not found', { status: 404 });

    const [background, font, avatar] = await Promise.all([
        readFile(join(process.cwd(), 'public/previews/challenge.png'), 'base64'),
        readFile(join(process.cwd(), 'public/fonts/Marksman.woff')),
        loadAvatar(preview.fromId),
    ]);

    const headline = `${preview.from} challenges ${preview.to ?? 'you'}!`;
    // Letters are about 0.42 of the font size wide, up to 0.56
    const headlineSize = Math.min(18, 184 / (headline.length * 0.45));

    return new ImageResponse(<div style={{ display: 'flex', width: '100%', height: '100%', fontFamily: 'Marksman', color: '#d7e2a3' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`data:image/png;base64,${background}`} width={px(200)} height={px(105)} alt="" style={{ position: 'absolute' }} />
        <div style={{
            position: 'absolute', width: px(200), height: px(25),
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: px(headlineSize), whiteSpace: 'nowrap',
        }}>{headline}</div>
        <div style={{
            position: 'absolute', left: px(36), top: px(38), width: px(40), height: px(41),
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: '#020a11', borderBottom: `${PX}px solid #020a11`, fontSize: px(27),
        }}>
            {avatar
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={avatar} width={px(40)} height={px(40)} alt="" />
                : preview.from[0].toUpperCase()}
        </div>
        <div style={{
            position: 'absolute', left: px(78), top: px(36), width: px(44), height: px(58),
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: px(24), textShadow: `0 ${px(2)}px 0 #020a11`,
        }}>vs</div>
    </div>, {
        width: px(200),
        height: px(105),
        fonts: [{ name: 'Marksman', data: font }],
        headers: { 'Cache-Control': 'public, max-age=3600' },
    });
}
