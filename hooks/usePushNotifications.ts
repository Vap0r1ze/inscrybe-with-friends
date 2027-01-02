import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { showViewing } from '@/lib/pusher';
import { getViewedPage } from '@/lib/realtimeChannels';
import { trpc, trpcProxy } from '@/lib/trpc';

const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isAppleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

async function getSubscription() {
    if (!canPush()) return null;
    const registration = await navigator.serviceWorker.getRegistration('/');
    return await registration?.pushManager.getSubscription() ?? null;
}

async function subscribe(key: string) {
    await navigator.serviceWorker.register('/sw.js');
    const { pushManager } = await navigator.serviceWorker.ready;
    await (await pushManager.getSubscription())?.unsubscribe();
    const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const { endpoint, keys } = subscription.toJSON();
    await trpcProxy.push.subscribe.mutate({ endpoint: endpoint!, p256dh: keys!.p256dh, auth: keys!.auth });
    return endpoint!;
}

export async function turnOffPush() {
    const subscription = await getSubscription();
    if (!subscription) return;
    await trpcProxy.push.unsubscribe.mutate({ endpoint: subscription.endpoint });
    await subscription.unsubscribe();
}

export type PushProblem = 'blocked' | 'install' | 'failed';

function usePushStatus(signedIn: boolean) {
    const [endpoint, setEndpoint] = useState<string | null>();
    useEffect(() => {
        getSubscription().then(subscription => setEndpoint(subscription?.endpoint ?? null), () => setEndpoint(null));
    }, []);
    return trpc.push.status.useQuery({ endpoint: endpoint ?? null }, {
        enabled: signedIn && endpoint !== undefined,
        refetchOnWindowFocus: false,
        staleTime: Infinity,
        retry: false,
    });
}

export function usePushNotifications(signedIn: boolean) {
    const utils = trpc.useUtils();
    const { data } = usePushStatus(signedIn);
    const [busy, setBusy] = useState(false);
    const [picked, setPicked] = useState<boolean | null>(null);
    const [problem, setProblem] = useState<PushProblem | null>(null);

    const key = data?.key;
    if (!key || !(canPush() || isAppleMobile())) return null;
    const on = picked ?? (data.thisDevice && Notification.permission === 'granted');

    const turnOn = async () => {
        if (!canPush()) return setProblem('install');
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') return setProblem(permission === 'denied' ? 'blocked' : null);
        await subscribe(key);
        setPicked(true);
    };
    const turnOff = async () => {
        await turnOffPush();
        setPicked(false);
    };
    const pick = async (next: boolean) => {
        if (busy || next === on) return;
        setBusy(true);
        setProblem(null);
        try {
            await (next ? turnOn() : turnOff());
            await utils.push.status.invalidate();
        } catch (error) {
            console.error(error);
            setProblem('failed');
        } finally {
            setBusy(false);
        }
    };
    return { on, pick, problem };
}

async function closeNotifications(tag: string) {
    if (!canPush()) return;
    const registration = await navigator.serviceWorker.getRegistration('/');
    for (const notification of await registration?.getNotifications({ tag }) ?? []) notification.close();
}

export function usePushViewing(userId: string | undefined) {
    const { data } = usePushStatus(!!userId);
    const router = useRouter();
    const page = router.isReady ? getViewedPage(router.asPath) : null;
    const viewer = data?.anyDevice ? userId : null;

    useEffect(() => {
        if (!viewer || !page) return;
        let stopViewing: (() => void) | null = null;
        const update = () => {
            const visible = document.visibilityState === 'visible';
            if (visible) closeNotifications(page).catch(() => {});
            if (visible === !!stopViewing) return;
            stopViewing?.();
            stopViewing = visible ? showViewing(viewer, page) : null;
        };
        update();
        document.addEventListener('visibilitychange', update);
        return () => {
            document.removeEventListener('visibilitychange', update);
            stopViewing?.();
        };
    }, [viewer, page]);
}
