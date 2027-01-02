import '@/styles/globals.css';
import Filters from '@/components/Filters';
import { SiteHead } from '@/components/SiteHead';
import styles from './app.module.css';
import { SessionProvider } from 'next-auth/react';
import { AppType } from 'next/app';
import { ReactNode } from 'react';
import { Rulebook } from '@/components/Rulebook';
import { Tooltip } from '@/components/ui/Tooltip';
import * as Tone from 'tone';
import { trpc } from '@/lib/trpc';
import { isClient } from '@/lib/utils';
import { PickName } from '@/components/account/PickName';
import { Navbar } from '@/components/nav/Navbar';
import { signInToPusher } from '@/lib/pusher';
import { isGamePage, isPlayPage, isPublicPlayPage } from '@/lib/routes';
import classNames from 'classnames';
import { MotionConfig } from 'motion/react';
import type { ChallengePreview } from '@/server/challenge-preview';
import { useReducedMotion } from '@/hooks/useSettings';
import { useScreenPixel } from '@/hooks/useScreenPixel';
import { useClickCursor } from '@/hooks/useClickCursor';
import { usePushViewing } from '@/hooks/usePushNotifications';
import { useSignIn } from '@/hooks/useSignIn';

// iOS Safari only applies :active on touch when the page listens for touchstart;
// HoverBorder shows its highlight on touch only while pressed (:active).
if (isClient) document.addEventListener('touchstart', () => {}, { passive: true });

/** Its own component, so its hooks come and go with it when moving between play pages and the rest of the site. */
function PlayScreen({ pathname, children }: { pathname: string, children: ReactNode }) {
    const reducedMotion = useReducedMotion();
    const { data: session, isPending } = trpc.user.getSession.useQuery(void 0, {
        refetchOnWindowFocus: false,
    });

    const mustSignIn = !session && !isPending && !isPublicPlayPage(pathname);
    useSignIn(mustSignIn);
    usePushViewing(session?.user.id);

    if (isPending || mustSignIn) return <div></div>;

    // Google doesn't tell us a name, so players who come from there still need one
    if (session && !session.user.name) {
        return <div className={styles.screen} onClick={() => Tone.start()}>
            <PickName />
            <Filters />
        </div>;
    }

    if (isClient && session) signInToPusher();

    // Game pages shrink the pixel unit on phones so the whole board fits the visible height
    const fitsScreen = isGamePage(pathname);
    const isReplay = pathname.startsWith('/play/replay/');

    return <div className={classNames(styles.play, fitsScreen && styles.fit, isReplay && styles.replay)} onClick={() => Tone.start()}>
        <SessionProvider>
            <MotionConfig reducedMotion={reducedMotion ? 'always' : 'never'}>
                <div className={styles.main}>
                    {children}
                </div>
                <Navbar className={styles.nav} />
                <Rulebook />
            </MotionConfig>
        </SessionProvider>
        <Filters />
    </div>;
}

const Screen: AppType<{ session: any }> = ({ Component, pageProps, ...appProps }) => {
    useScreenPixel();
    useClickCursor();

    // Standalone screens get the same pixel scale and screen effects as the game
    if (['/', '/404', '/privacy', '/credits', '/delete-account', '/auth/signin', '/auth/error', '/auth/internal-error'].includes(appProps.router.pathname)) {
        return <div className={styles.screen} onClick={() => Tone.start()}>
            <SessionProvider>
                <Component {...pageProps} />
            </SessionProvider>
            <Filters />
        </div>;
    }

    if (appProps.router.pathname.startsWith('/auth/')) {
        return <SessionProvider>
            <Component {...pageProps} />
        </SessionProvider>;
    }

    if (isPlayPage(appProps.router.pathname)) {
        return <PlayScreen pathname={appProps.router.pathname}>
            <Component {...pageProps} />
        </PlayScreen>;
    }

    return <div className={styles.app} onClick={() => Tone.start()}>
        <SessionProvider>
            <Component {...pageProps} />
        </SessionProvider>
    </div>;
};

// Outside Screen so the tags are in the server HTML even when signed out
// Tooltip is outside Screen's effects: they redraw the whole screen when anything inside them moves
const App: AppType<{ session: any, challengePreview?: ChallengePreview | null }> = props => <>
    <SiteHead pathname={props.router.pathname} challenge={props.pageProps.challengePreview} />
    <Screen {...props} />
    <Tooltip />
</>;

export default trpc.withTRPC(App);
