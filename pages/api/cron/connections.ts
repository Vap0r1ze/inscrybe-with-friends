import type { NextApiRequest, NextApiResponse } from 'next';

import { isCronRequest } from '@/server/cron';
import { logger } from '@/server/logger';
import { countConnections } from '@/server/pusher';

export default async function handler(request: NextApiRequest, response: NextApiResponse) {
    if (!isCronRequest(request)) {
        return response.status(401).json({ success: false, error: 'Unauthorized' });
    }

    const connections = await countConnections();
    logger.event('pusher.connections', 'Counted connections', { connections });
    logger.flush();
    response.status(200).json({ success: true, connections });
}
