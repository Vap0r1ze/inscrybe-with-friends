import { isLocalDevelopment } from '@/lib/environment';
import { localUsers } from '@/lib/local-users';
import { prisma } from '@/server/db';
import { redis } from '@/server/kv';
import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
    if (!isLocalDevelopment || process.env.NODE_ENV === 'production') {
        return NextResponse.json({ error: 'Local authentication is disabled' }, { status: 404 });
    }

    const body = await request.json().catch(() => null) as { userId?: unknown } | null;
    const localUser = localUsers.find(user => user.id === body?.userId);
    if (!localUser) return NextResponse.json({ error: 'Unknown local user' }, { status: 400 });

    await prisma.user.upsert({
        where: { id: localUser.id },
        update: { name: localUser.name, image: localUser.image },
        create: localUser,
    });

    const sessionToken = randomUUID();
    const expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await redis.set(`session:${sessionToken}`, localUser.id, { PXAT: expires.getTime() });

    const response = NextResponse.json({ user: localUser });
    response.cookies.set('authjs.session-token', sessionToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: request.nextUrl.protocol === 'https:',
        path: '/',
        expires,
    });
    return response;
}
