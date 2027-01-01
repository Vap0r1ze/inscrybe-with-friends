import type { NextApiRequest } from 'next';

export const isCronRequest = (request: NextApiRequest) =>
    !!process.env.CRON_SECRET && request.headers.authorization === `Bearer ${process.env.CRON_SECRET}`;
