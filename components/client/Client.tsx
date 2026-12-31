import styles from './Client.module.css';
import { ErrorBoundary, FallbackProps } from 'react-error-boundary';
import { ClientContext } from '@/hooks/useClient';
import { animationDurations } from '@/hooks/eventPresentation';
import { useClientStore } from '@/hooks/useClientStore';
import { useReducedMotion, useSettingsStore } from '@/hooks/useSettings';
import { MotionConfig } from 'motion/react';
import { CSSProperties, ReactNode, memo, useEffect, useMemo } from 'react';
import { Box } from '../ui/Box';
import { Text } from '../ui/Text';
import { Board } from './Board';
import { LeftInfo } from './LeftInfo';
import { RightInfo } from './RightInfo';
import { Hand } from './Hand';
import { DebugEvents, DebugInfo } from './Debug';
import { NSlice } from '../ui/NSlice';
import { useBattleSheet, useBattleThemeStore } from '@/hooks/useBattleTheme';
import classNames from 'classnames';
import { OpponentStrip, PlayerStrip } from './mobile/Strips';
import { useReplay } from './ReplayContext';
import { Piles } from './ui/Piles';
import { HiddenHand } from './ui/HiddenHand';
import { DeckNameContext } from './DeckNameContext';
import { ForfeitContext } from './ForfeitContext';
import { WatchContext, WatchedPlayers } from './WatchContext';

export interface ClientProps {
    id: string
    className?: string
    debug?: boolean
    /** Name of the viewing player's deck, if known (shown over Hoarder's deck on phones). */
    deckName?: string | null
    /** Treat the player as asking for reduced motion, whatever their settings say. */
    forceReducedMotion?: boolean
    /** The game is over: stop asking the player to draw. */
    ended?: boolean
    /** Shown along the top of the hand. */
    notice?: ReactNode
    /** Who is playing, when it's someone else's game. */
    watching?: WatchedPlayers | null
    onForfeit?: () => void
}
export const Client = memo(function Client({ id, className, debug, deckName = null, forceReducedMotion = false, ended = false, notice, watching = null, onForfeit }: ClientProps) {
    const replay = useReplay();
    const battleTheme = useBattleSheet();
    const theme = useBattleThemeStore(state => state.theme);
    // Only what this component draws: children subscribe to their own parts of the client
    const hasClient = useClientStore(state => !!state.clients[id]);
    const lanes = useClientStore(state => state.clients[id]?.fight.opts.lanes);
    const error = useClientStore(state => state.clients[id]?.errors[0]);

    const onDismissError = () => {
        useClientStore.getState().setClient(id, client => ({ ...client, errors: client.errors.slice(1) }));
    };

    const settingsSpeed = useSettingsStore(state => state.animationSpeed);
    const speed = useClientStore(state => state.clients[id]?.speed) ?? settingsSpeed;
    const reducedMotion = useReducedMotion() || forceReducedMotion;
    const animationVars = useMemo(() => {
        const vars: Record<string, string> = {};
        const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
        for (const [key, value] of Object.entries(animationDurations)) {
            // CSS transitions only move things, so reduced motion snaps them.
            vars[`--event-${key}-duration`] = reducedMotion ? '0s' : `${value / safeSpeed}s`;
        }
        return vars;
    }, [speed, reducedMotion]);

    useEffect(() => {
        return useClientStore.getState().onUIOpen(id);
    }, [id]);

    useEffect(() => {
        const onVisibilityChange = () => {
            if (document.hidden) useClientStore.getState().flush(id);
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => document.removeEventListener('visibilitychange', onVisibilityChange);
    }, [id]);

    return <div className={classNames(styles.root, className)} data-theme={theme}>
        <ErrorBoundary fallbackRender={ClientError}>
            {hasClient ? <div className={classNames(styles.client, { [styles.replay]: replay })} style={{
                '--lane-count': lanes,
                ...animationVars,
            } as CSSProperties}>
                <MotionConfig reducedMotion={reducedMotion ? 'always' : 'never'}>
                    <ClientContext.Provider value={id}>
                        <WatchContext.Provider value={watching}>
                            <ForfeitContext.Provider value={onForfeit}>
                                <DeckNameContext.Provider value={deckName}>
                                    <LeftInfo />
                                    {replay && <div className={styles.replayTop}>
                                        <div className={styles.replayHand}><HiddenHand side="opposing" /></div>
                                        <Piles side="opposing" />
                                    </div>}
                                    <div className={classNames(styles.gap, styles.stripGap)} />
                                    <OpponentStrip />
                                    <div className={classNames(styles.gap, styles.boardGap)} />
                                    <Board />
                                    <div className={classNames(styles.gap, styles.boardGap)} />
                                    <PlayerStrip />
                                    <div className={classNames(styles.gap, styles.stripGap)} />
                                    <RightInfo />
                                    <NSlice
                                        className={styles.middle}
                                        sheet={battleTheme}
                                        name="middle"
                                        cols={[0]}
                                        rows={[4]}
                                    />
                                    <Hand ended={ended} notice={notice} />
                                    {debug && <><DebugEvents /><DebugInfo /></>}
                                    {error != null && <div className={styles.errorBackdrop} onClick={onDismissError}>
                                        <div className={styles.error} onClick={e => e.stopPropagation()}>
                                            <Box>
                                                <Text size={12}>{error}</Text>
                                            </Box>
                                        </div>
                                    </div>}
                                </DeckNameContext.Provider>
                            </ForfeitContext.Provider>
                        </WatchContext.Provider>
                    </ClientContext.Provider>
                </MotionConfig>
            </div> : <Box className={styles.missing}>
                <Text size={20}>CLIENT MISSING</Text>
            </Box>}
        </ErrorBoundary>
    </div>;
});

const realTrace = /^ *at ([\w$.]+) \((?:[\w\-]+:\/\/\/?)?(.+?\.tsx?):(\d+):(\d+)\)$/;
const ClientError = ({ error }: FallbackProps) => {
    let stack: string[] = [];
    if (error instanceof Error && error.stack) {
        for (const line of error.stack.split('\n').slice(1))
            if (realTrace.test(line)) stack.push(line.replace(realTrace, '$1 @ $2:$3:$4'));
    }
    return <Box className={styles.missing}>
        <Text size={20}>CLIENT ERROR</Text>
        <Text size={14}>{`${error}`}</Text>
        {stack.map((line, i) => <Text key={i}>{line}</Text>)}
    </Box>;
};
