import { NextApiRequest, NextApiResponse } from 'next';

import { getAvatar } from '@/server/avatar';

// Redirects to a user's current Discord avatar
export default async function handler(request: NextApiRequest, response: NextApiResponse) {
    const id = request.query.id;
    if (typeof id !== 'string') return response.status(400).end();

    const image = await getAvatar(id);
    if (!image) return response.status(404).end();

    response.setHeader('Cache-Control', 'public, max-age=3600');
    response.redirect(302, image);
}
