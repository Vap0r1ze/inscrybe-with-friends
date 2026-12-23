import { NextApiRequest, NextApiResponse } from 'next';

import { isUploadedAvatar } from '@/lib/avatars';
import { getAvatar } from '@/server/avatar';

// Redirects to a user's current Discord avatar, or sends a bot's uploaded one
export default async function handler(request: NextApiRequest, response: NextApiResponse) {
    const id = request.query.id;
    if (typeof id !== 'string') return response.status(400).end();

    const image = await getAvatar(id);
    if (!image) return response.status(404).end();

    const isUploaded = isUploadedAvatar(image);
    // Bots start out with a default avatar, so those are short too, or a first upload would take an hour to show
    const maxAge = isUploaded || image.includes('/embed/avatars/') ? 10 * 60 : 60 * 60;
    // Browsers reuse it for that long, then for a day show the old one while fetching the new one
    response.setHeader('Cache-Control', `public, max-age=${maxAge}, stale-while-revalidate=86400`);
    // Without its own header, Vercel would use up stale-while-revalidate and not send it to the browser
    response.setHeader('Vercel-CDN-Cache-Control', 'no-store');
    if (isUploaded) {
        response.setHeader('Content-Type', 'image/png');
        return response.send(Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'));
    }
    response.redirect(302, image);
}
