import styles from './Client.module.css';
import { ErrorBoundary, FallbackProps } from 'react-error-boundary';
import { ClientContext, animationDurations, useClientStore } from '@/hooks/useClientStore';
import { useSettingsStore } from '@/hooks/useSettings';
import { MotionConfig, useReducedMotion } from 'motion/react';
import { CSSProperties, memo, useEffect, useMemo } from 'react';
import { Box } from '../ui/Box';
import { Text } from '../ui/Text';
import { Board } from './Board';
import { LeftInfo } from './LeftInfo';
import { RightInfo } from './RightInfo';
import { Hand } from './Hand';
import { DebugEvents, DebugInfo } from './Debug';
import { NSlice } from '../ui/NSlice';
import { useBattleSheet } from '@/hooks/useBattleTheme';
import classNames from 'classnames';
import { OpponentStrip, PlayerStrip } from './mobile/Strips';
import { DeckNameContext } from './DeckNameContext';

export interface ClientProps {
    id: string
    className?: string
    debug?: boolean
    /** Name of the viewing player's deck, if known (shown over Hoarder's deck on phones). */
    deckName?: string | null
    /** Treat the player as asking for reduced motion, whatever their system says. */
    forceReducedMotion?: boolean
}
export const Client = memo(function Client({ id, className, debug, deckName = null, forceReducedMotion = false }: ClientProps) {
    const battleTheme = useBattleSheet();
    const client = useClientStore(state => state.clients[id]);

    const onDismissError = () => {
        useClientStore.getState().setClient(id, client => ({ ...client, errors: client.errors.slice(1) }));
    };

    const speed = useSettingsStore(state => state.animationSpeed);
    const reducedMotion = (useReducedMotion() ?? false) || forceReducedMotion;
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

    return <div className={classNames(styles.root, className)}>
        <ErrorBoundary fallbackRender={ClientError}>
            {client ? <div className={styles.client} style={{
                '--lane-count': client.fight.opts.lanes,
                ...animationVars,
            } as CSSProperties}>
                <MotionConfig reducedMotion={forceReducedMotion ? 'always' : 'user'}>
                    <ClientContext.Provider value={id}>
                        <DeckNameContext.Provider value={deckName}>
                            <LeftInfo />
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
                            <Hand />
                            {debug && <><DebugEvents /><DebugInfo /></>}
                            {client.errors[0] != null && <div className={styles.errorBackdrop} onClick={onDismissError}>
                                <div className={styles.error} onClick={e => e.stopPropagation()}>
                                    <Box>
                                        <Text size={12}>{client.errors[0]}</Text>
                                    </Box>
                                </div>
                            </div>}
                        </DeckNameContext.Provider>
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
