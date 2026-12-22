import { NextApiRequest, NextApiResponse } from 'next';

import { getAvatar } from '@/server/avatar';

// Redirects to a user's current Discord avatar
export default async function handler(request: NextApiRequest, response: NextApiResponse) {
    const id = request.query.id;
    if (typeof id !== 'string') return response.status(400).end();

    const image = await getAvatar(id);
    if (!image) return response.status(404).end();

    // Browsers reuse it for an hour, then for a day show the old one while fetching the new one
    response.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    // Without its own header, Vercel would use up stale-while-revalidate and not send it to the browser
    response.setHeader('Vercel-CDN-Cache-Control', 'no-store');
    response.redirect(302, image);
}
