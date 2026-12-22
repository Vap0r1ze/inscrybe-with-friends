import '@/styles/globals.css';
import Filters from '@/components/Filters';
import { SiteHead } from '@/components/SiteHead';
import styles from './app.module.css';
import { SessionProvider, signIn } from 'next-auth/react';
import { AppType } from 'next/app';
import { Text } from '@/components/ui/Text';
import { Rulebook } from '@/components/Rulebook';
import { Tooltip } from '@/components/ui/Tooltip';
import * as Tone from 'tone';
import { trpc } from '@/lib/trpc';
import { isClient } from '@/lib/utils';
import { Navbar } from '@/components/nav/Navbar';
import { pusherClient } from '@/lib/pusher';
import { isLocalDevelopment } from '@/lib/environment';
import { isGamePage, isPlayPage } from '@/lib/routes';
import classNames from 'classnames';
import { MotionConfig } from 'motion/react';
import type { ChallengePreview } from '@/server/challenge-preview';
import { useReducedMotion } from '@/hooks/useSettings';
import { useScreenPixel } from '@/hooks/useScreenPixel';
import { useClickCursor } from '@/hooks/useClickCursor';

// iOS Safari only applies :active on touch when the page listens for touchstart;
// HoverBorder shows its highlight on touch only while pressed (:active).
if (isClient) document.addEventListener('touchstart', () => {}, { passive: true });

const Screen: AppType<{ session: any }> = ({ Component, pageProps, ...appProps }) => {
    const version = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'dev';

    const reducedMotion = useReducedMotion();
    useScreenPixel();
    useClickCursor();

    const versionTag = <div className={styles.version}>
        <Text>Alpha ({ version })</Text>
    </div>;

    // Standalone screens get the same pixel scale and screen effects as the game
    if (appProps.router.pathname === '/' || appProps.router.pathname === '/auth/signin') {
        return <div className={styles.screen} onClick={() => Tone.start()}>
            <SessionProvider>
                <Component {...pageProps} />
            </SessionProvider>
            <Filters />
            {versionTag}
        </div>;
    }

    if (appProps.router.pathname.startsWith('/auth/')) {
        return <SessionProvider>
            <Component {...pageProps} />
        </SessionProvider>;
    }

    if (isPlayPage(appProps.router.pathname)) {
        const { data: session } = trpc.user.getSession.useQuery(void 0, {
            refetchOnWindowFocus: false,
        });

        if (!session) {
            if (isClient) {
                if (isLocalDevelopment) window.location.replace('/auth/signin');
                else signIn('discord');
            }
            return <div></div>;
        }

        if (isClient) {
            window.pusherClient = pusherClient;
            pusherClient.signin();
        };

        // Game pages shrink the pixel unit on phones so the whole board fits the visible height
        const fitsScreen = isGamePage(appProps.router.pathname);
        const isReplay = appProps.router.pathname.startsWith('/play/replay/');

        return <div className={classNames(styles.play, fitsScreen && styles.fit, isReplay && styles.replay)} onClick={() => Tone.start()}>
            <SessionProvider>
                <MotionConfig reducedMotion={reducedMotion ? 'always' : 'never'}>
                    <div className={styles.main}>
                        <Component {...pageProps} />
                    </div>
                    <Navbar className={styles.nav} />
                    <Rulebook />
                </MotionConfig>
            </SessionProvider>
            <Filters />
            {versionTag}
        </div>;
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
