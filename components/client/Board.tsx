import styles from './Board.module.css';
import { Spritesheets } from '@/lib/spritesheets';
import { Sprite } from '../sprites/Sprite';
import classNames from 'classnames';
import cursors from '@/styles/cursors.module.css';
import { useBoardPlay } from '@/hooks/useBoardPlay';
import { useFight } from '@/hooks/useClient';
import { memo, useMemo } from 'react';
import { HoverBorder } from '../ui/HoverBorder';
import { CardSprite } from '../sprites/CardSprite';
import { rulesets } from '@/lib/defs/prints';
import { useRulebookRuleset } from '@/hooks/useRulebook';
import { FieldPos } from '@/lib/engine/Card';
import { getCircuit } from '@/lib/engine/field';
import { PlayedCard } from './animations/PlayedCard';
import { AnimatePresence } from 'motion/react';
import { FIGHT_SIDES, Fight, FightSide } from '@/lib/engine/Fight';
import { entries, fromEntries } from '@/lib/utils';
import { SpriteBorder } from '../ui/SpriteBorder';
import { NSlice } from '../ui/NSlice';
import { useBattleSheet, useBattleTheme } from '@/hooks/useBattleTheme';
import { Projectiles } from './animations/Projectiles';
import { HiddenHand } from './ui/HiddenHand';
import { HauntedSpace } from './ui/HauntedSpace';
import { PickOverlay } from './ui/PickOverlay';
import { RelocateOverlay } from './ui/RelocateOverlay';
import { useAsker } from './ui/PickPrompt';
import { SacOverlay } from './ui/SacOverlay';
import { useElementSize, useMediaQuery } from '@mantine/hooks';
import { useEm } from '@/hooks/dom/useEm';
import { useReplay } from './ReplayContext';

export const Board = memo(function Board() {
    const battleTheme = useBattleSheet();
    const ruleset = useFight(fight => fight.opts.ruleset);
    const { prints } = rulesets[ruleset];
    useRulebookRuleset(ruleset);
    const field = useFight(fight => fight.field);
    const haunted = useFight(fight => fight.haunted);
    const seesHand = useFight(fight => !!(fight as Partial<Fight<FightSide>>).hands?.opposing);
    const asker = useAsker();
    const replay = useReplay();
    const { canPlay, canActivate, hammering, sacs, needsSac, laneCanSac, toggleSac, onTryPlay, onHammer, onActivateLane } = useBoardPlay();
    // No hover on touch screens: show the marching-ants border on everything you can tap right now.
    const isTouch = useMediaQuery('(hover: none)') ?? false;
    useBattleTheme(rulesets[ruleset].theme);

    const hauntedSpace = (side: FightSide, lane: number) => {
        const sigils = field[side][lane] ? null : haunted?.[side][lane];
        return sigils?.length ? <HauntedSpace sigils={sigils} /> : null;
    };
    const askerOutline = (side: FightSide) => {
        if (asker?.sigil === 'pinch' || asker?.pos[0] !== 'field' || asker.pos[1][0] !== side) return null;
        return <div className={styles.asker} style={{ left: `${44 * asker.pos[1][1]}em` }} />;
    };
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
            <div className={styles.played} data-can-activate={canActivate || null}>
                {field.player.map((card, i) => (
                    <div key={i} data-z-plane data-hover-target className={classNames(styles.card, {
                        [styles.empty]: !card,
                        [cursors.hammer]: card && hammering,
                    })} onClick={() => onHammer(i)}>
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
            {needsSac && <SacOverlay cards={field.player} canSac={laneCanSac} sacs={sacs} isTouch={isTouch} onToggle={toggleSac} />}
            <PickOverlay side="player" />
            <RelocateOverlay side="player" />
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
            <PickOverlay side="opposing" />
            <RelocateOverlay side="opposing" />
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
