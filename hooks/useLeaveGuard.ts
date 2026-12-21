import { useRouter } from 'next/router';
import { useCallback, useEffect, useRef, useState } from 'react';

// Throwing from routeChangeStart is the only way to stop a pages router navigation
const ROUTE_CHANGE_STOPPED = 'Route change stopped: unsaved changes';

/**
 * While `active`, holds navigation away from the page until `leave` is called. Closing the tab,
 * reloading or going to another site can't be held, so those get the browser's own alert.
 */
export function useLeaveGuard(active: boolean) {
    const router = useRouter();
    const [heldNavigation, setHeldNavigation] = useState<{ go: () => void } | null>(null);
    const leavingRef = useRef(false);

    useEffect(() => {
        if (!active) return;
        const pageState = window.history.state;
        const pageUrl = window.location.href;

        function onRouteChangeStart(url: string) {
            if (leavingRef.current) return;
            setHeldNavigation({ go: () => router.push(url) });
            router.events.emit('routeChangeError', ROUTE_CHANGE_STOPPED, url, { shallow: false });
            throw ROUTE_CHANGE_STOPPED;
        }
        function onUnhandledRejection(event: PromiseRejectionEvent) {
            if (event.reason === ROUTE_CHANGE_STOPPED) event.preventDefault();
        }
        function onBeforeUnload(event: BeforeUnloadEvent) {
            if (!leavingRef.current) event.preventDefault();
        }

        router.events.on('routeChangeStart', onRouteChangeStart);
        // The browser has already moved by the time this runs, so put this page's entry back on top
        router.beforePopState(() => {
            if (leavingRef.current) return true;
            window.history.pushState(pageState, '', pageUrl);
            setHeldNavigation({ go: () => window.history.back() });
            return false;
        });
        window.addEventListener('unhandledrejection', onUnhandledRejection);
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => {
            router.events.off('routeChangeStart', onRouteChangeStart);
            router.beforePopState(() => true);
            window.removeEventListener('unhandledrejection', onUnhandledRejection);
            window.removeEventListener('beforeunload', onBeforeUnload);
        };
    }, [active, router]);

    const stay = useCallback(() => setHeldNavigation(null), []);
    const leave = () => {
        leavingRef.current = true;
        setHeldNavigation(null);
        heldNavigation?.go();
    };

    return { isLeaving: !!heldNavigation, stay, leave };
}
