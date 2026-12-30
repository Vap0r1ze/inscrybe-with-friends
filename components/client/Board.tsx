import styles from './Board.module.css';
import { Spritesheets } from '@/lib/spritesheets';
import { Sprite } from '../sprites/Sprite';
import classNames from 'classnames';
import cursors from '@/styles/cursors.module.css';
import { useClientActions, useClientProp, useFight, useHolding } from '@/hooks/useClientStore';
import { memo, useCallback, useEffect, useMemo } from 'react';
import { HoverBorder } from '../ui/HoverBorder';
import { CardSprite } from '../sprites/CardSprite';
import { rulesets } from '@/lib/defs/prints';
import { Sigil } from '@/lib/defs/sigils';
import { useRulebookRuleset } from '@/hooks/useRulebook';
import { useSet } from '@/hooks/useSet';
import { FieldPos } from '@/lib/engine/Card';
import { getBloods, getCircuit, getRoomOnSac, getSacRules } from '@/lib/engine/field';
import { PlayedCard } from './animations/PlayedCard';
import { AnimatePresence } from 'motion/react';
import { FIGHT_SIDES, Fight, FightSide } from '@/lib/engine/Fight';
import { entries, fromEntries } from '@/lib/utils';
import { SpriteBorder } from '../ui/SpriteBorder';
import { NSlice } from '../ui/NSlice';
import { useBattleSheet, useBattleTheme } from '@/hooks/useBattleTheme';
import { Projectiles } from './animations/Projectiles';
import { triggerSound } from '@/hooks/useAudio';
import { HiddenHand } from './ui/HiddenHand';
import { HauntedSpace } from './ui/HauntedSpace';
import { useAsker } from './ui/PickPrompt';
import { useElementSize, useMediaQuery } from '@mantine/hooks';
import { useEm } from '@/hooks/dom/useEm';
import { useReplay } from './ReplayContext';
import { useWatching } from './WatchContext';

export const Board = memo(function Board() {
    const battleTheme = useBattleSheet();
    const ruleset = useFight(fight => fight.opts.ruleset);
    const { prints } = rulesets[ruleset];
    useRulebookRuleset(ruleset);
    const field = useFight(fight => fight.field);
    const haunted = useFight(fight => fight.haunted);
    const seesHand = useFight(fight => !!(fight as Partial<Fight<FightSide>>).hands?.opposing);
    const asker = useAsker();
    const hand = useFight(fight => fight.hands.player);
    const replay = useReplay();
    // Replays and watched games only show the moves
    const viewOnly = !!useWatching() || !!replay;
    const isPlayTurn = useFight(fight => !viewOnly && fight.turn.side === 'player' && fight.turn.phase === 'play');
    const mustPlay = useFight(fight => fight.mustPlay.player);
    const [hammering, setHammering] = useClientProp('hammering');
    const [holdingIdx, setHolding] = useHolding();
    const [pending] = useClientProp('pending');
    const { sendAction, sendResponse } = useClientActions();
    const [sacs, { clear: clearSacs, toggle: toggleSac }] = useSet<number>();
    // No hover on touch screens: show the marching-ants border on everything you can tap right now.
    const isTouch = useMediaQuery('(hover: none)') ?? false;
    const request = useFight(fight => !viewOnly && fight.waitingFor?.side === 'player' ? fight.waitingFor.req : null);
    const pick = request?.type === 'pick' && !pending ? request : null;
    useBattleTheme(rulesets[ruleset].theme);

    const holding = holdingIdx == null ? null : hand[holdingIdx];
    const holdingPrint = holding && prints[holding.print];
    let canPlay = !!(isPlayTurn && !pending && holding);
    if (holdingPrint?.cost?.type === 'blood' && holdingIdx !== mustPlay) {
        canPlay = false;
    }

    const sacRules = useMemo(() => getSacRules(field.player, holding), [field.player, holding]);
    const laneBloods = field.player.map((card) => getBloods(prints, [card], sacRules));
    const laneCanSac = field.player.map((card, i) => {
        if (!card) return false;
        if (laneBloods[i] <= 0) return false;
        if (sacs.includes(i)) return true;
        if (getRoomOnSac(field.player, [card, ...sacs.map(i => field.player[i])]) < 1) return false;
        return true;
    });

    let needsSac = false;
    if (holdingPrint?.cost?.type === 'blood') needsSac = laneBloods.reduce((a, b) => a + b) >= holdingPrint.cost.amount;
    if (mustPlay != null) needsSac = false;

    // Sends the held card; sacrifice picks go through here too once they cover a blood cost
    const sendPlay = useCallback((lane: number) => {
        if (holdingIdx == null || pending) return;
        sendAction('play', { lane, card: holdingIdx, sacs });
        clearSacs();
        setHolding(null);
        setHammering(false);
    }, [clearSacs, holdingIdx, pending, sacs, sendAction, setHolding, setHammering]);
    const onTryPlay = useCallback((lane: number) => {
        if (canPlay) sendPlay(lane);
    }, [canPlay, sendPlay]);

    const onPick = (idx: number) => {
        sendResponse('pick', { idx });
        setHammering(false);
    };
    const pickOverlay = (side: FightSide) => {
        if (!pick?.targets.some(target => target[0] === side)) return null;
        const overlay = asker?.sigil ?? 'sniper';
        return <div className={styles.targets}>
            {field[side].map((_, lane) => {
                const idx = pick.targets.findIndex(target => target[0] === side && target[1] === lane);
                return <div
                    key={lane}
                    className={classNames(styles.slot, cursors.clickable, { [styles.notTarget]: idx < 0 })}
                    onClick={() => onPick(idx)}
                >
                    <Sprite className={styles.target} sheet={Spritesheets.pickOverlays} name={overlay} />
                    <Sprite className={styles.targetHover} sheet={Spritesheets.pickOverlays} name={`${overlay}Hover`} />
                </div>;
            })}
        </div>;
    };
    const hauntedSpace = (side: FightSide, lane: number) => {
        const sigils = field[side][lane] ? null : haunted?.[side][lane];
        return sigils?.length ? <HauntedSpace sigils={sigils} /> : null;
    };
    const askerOutline = (side: FightSide) => {
        if (asker?.pos[0] !== 'field' || asker.pos[1][0] !== side) return null;
        return <div className={styles.asker} style={{ left: `${44 * asker.pos[1][1]}em` }} />;
    };
    const onHammer = (lane: number) => {
        if (pending) return;
        sendAction('hammer', { lane });
        setHolding(null);
        setHammering(false);
    };
    const onActivate = useCallback((lane: number, sigil: Sigil) => {
        if (pending) return;
        sendAction('activate', { lane, sigil }, {
            InsufficientResources: () => triggerSound('error'),
        });
        setHolding(null);
        setHammering(false);
    }, [pending, sendAction, setHolding, setHammering]);

    const onActivateLane = useMemo(() => {
        return Array.from({ length: field.player.length }, (card, i) => (sigil: Sigil) => onActivate(i, sigil));
    }, [field.player.length, onActivate]);

    useEffect(() => {
        if (holdingPrint?.cost?.type === 'blood') {
            const bloods = getBloods(prints, sacs.map(i => field.player[i]), sacRules);
            if (bloods >= holdingPrint.cost.amount) {
                sendPlay(holdingIdx!);
            };
        }
    }, [field.player, holdingIdx, sacs, sendPlay, holdingPrint?.cost, prints, sacRules]);

    useEffect(() => {
        clearSacs();
    }, [holding, clearSacs]);

    const fieldPos = useMemo(() => {
        return fromEntries(FIGHT_SIDES.map(side => [side, field[side].map((card, i) => [side, i] as FieldPos)]));
    }, [field.player.length]); // eslint-disable-line react-hooks/exhaustive-deps

    const circuits = useMemo(() => {
        return fromEntries(entries(field).map(([side, cards]) => [side, getCircuit(prints, cards)]));
    }, [prints, field]);

    const { ref: boardRef, height: boardHeight } = useElementSize<HTMLDivElement>();
    const em = useEm(boardRef);
    const canOpposingHandExceedBoard = !!replay || boardHeight / em >= 186;
    const handOnTop = canOpposingHandExceedBoard || seesHand;
    const opposingHand = (
        <div key="opposing-hand" className={classNames(styles.opposingHand, {
            [styles.canExceedBoard]: canOpposingHandExceedBoard && !replay && !seesHand,
            [styles.seen]: seesHand && !replay,
        })}>
            <HiddenHand side="opposing" fill={!!replay} />
        </div>
    );

    return <div className={styles.board} ref={boardRef}>
        <Sprite className={styles.boardBg} sheet={battleTheme} name="board" />
        <SpriteBorder className={styles.boardTiles} sheet={battleTheme} name="board" slice={[60, 0, 60, 0]} />
        <div data-z-plane className={classNames(styles.boardRow, styles.playerRow)}>
            {field.player.map((card, i) => (
                <div key={i} data-hover-target className={classNames(styles.cardSlot, { [cursors.clickable]: canPlay })} onClick={() => onTryPlay(i)}>
                    <Sprite className={styles.cardSlotBase} sheet={battleTheme} name="slot" />
                    <Sprite className={styles.cardSlotHover} sheet={battleTheme} name="slotHover" />
                    {hauntedSpace('player', i)}
                    {canPlay && !isTouch && <HoverBorder color="--ui" />}
                </div>
            ))}
            <div className={styles.played} data-can-activate={(isPlayTurn && !pending) || null}>
                {field.player.map((card, i) => (
                    <div key={i} data-z-plane data-hover-target className={classNames(styles.card, {
                        [styles.empty]: !card,
                        [cursors.hammer]: card && hammering,
                    })} onClick={() => hammering && onHammer(i)}>
                        {circuits.player[i] === 'circuit' && (
                            <Sprite className={styles.circuit} sheet={Spritesheets.cards} name="circuit" />
                        )}
                        <AnimatePresence initial={false}>
                            {card && (
                                <PlayedCard lane={i} uid={card.uid} key={card.uid ?? 'player'}>
                                    <CardSprite
                                        print={prints[card.print]}
                                        ruleset={ruleset}
                                        state={card.state}
                                        onActivate={onActivateLane[i]}
                                        fieldPos={fieldPos.player[i]}/>
                                </PlayedCard>
                            )}
                        </AnimatePresence>
                        {card && hammering && <HoverBorder color={circuits.player[i] === 'circuit' ? '--flow' : '--ui'} alwaysPlay={isTouch} />}
                    </div>
                ))}
            </div>
            {needsSac && <div className={styles.sacs}>
                {field.player.map((card, i) => (
                    <div
                        key={i}
                        data-hover-target
                        className={classNames(styles.slot, {
                            [styles.canSac]: laneCanSac[i],
                            [cursors.sacrifice]: laneCanSac[i],
                            [styles.selected]: sacs.includes(i),
                            [styles.empty]: !card,
                        })}
                        onClick={() => toggleSac(i)}
                    >
                        <Sprite className={styles.sac} sheet={Spritesheets.cards} name="sac" />
                        {laneCanSac[i] && <HoverBorder color="--ui" alwaysPlay={isTouch} />}
                    </div>
                ))}
            </div>}
            {pickOverlay('player')}
            {askerOutline('player')}
        </div>
        <div data-z-plane className={styles.boardRow}>
            {field.opposing.map((card, i) => <div key={i} className={styles.cardSlot}>
                <Sprite className={styles.cardSlotBase} sheet={battleTheme} name="slot" />
                <Sprite className={styles.cardSlotHover} sheet={battleTheme} name="slotHover" />
                {hauntedSpace('opposing', i)}
            </div>)}
            <div className={styles.played}>
                {field.opposing.map((card, i) => (
                    <div key={i} data-z-plane className={classNames(styles.card, {
                        [styles.empty]: !card,
                    })}>
                        <AnimatePresence initial={false}>
                            {card && (
                                <PlayedCard lane={i} uid={card.uid} opposing key={card.uid ?? 'opposing'}>
                                    {card && <CardSprite
                                        print={prints[card.print]}
                                        ruleset={ruleset}
                                        state={card.state}
                                        noCost
                                        fieldPos={fieldPos.opposing[i]}
                                    />}
                                </PlayedCard>
                            )}
                        </AnimatePresence>
                        {circuits.opposing[i] === 'circuit' && (
                            <Sprite className={styles.circuit} sheet={Spritesheets.cards} name="circuit" />
                        )}
                    </div>
                ))}
            </div>
            {pickOverlay('opposing')}
            {askerOutline('opposing')}
        </div>
        {!handOnTop && opposingHand}
        <NSlice
            className={styles.border}
            sheet={battleTheme}
            name="boardBorder"
            rows={[4, 0, 4, 60]}
            cols={[4, 0, 4]}
        />
        {handOnTop && opposingHand}
        <Projectiles />
    </div>;
});
