import type { NextApiRequest, NextApiResponse } from 'next';

const name = process.env.VERCEL_ENV === 'production' ? 'Inscrybe' : 'Inscrybe (Dev)';

const manifest = {
    id: '/',
    name,
    short_name: name,
    description: 'Play Inscrybe with friends, or by yourself against bots.',
    lang: 'en',
    start_url: '/play',
    scope: '/',
    display: 'standalone',
    background_color: '#020a11',
    theme_color: '#000000',
    categories: ['games'],
    icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
};

export default function handler(_req: NextApiRequest, res: NextApiResponse) {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=86400, must-revalidate');
    res.status(200).send(JSON.stringify(manifest));
}
