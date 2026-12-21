import styles from './Hand.module.css';
import { useClientActions, useClientProp, useFight, useHolding } from '@/hooks/useClientStore';
import classNames from 'classnames';
import { HoverBorder } from '../ui/HoverBorder';
import { memo, PointerEvent, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Sprite } from '../sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { DeckType } from '@/lib/engine/Deck';
import { CardSelection } from './animations/CardSelection';
import { useMediaQuery } from '@mantine/hooks';
import { useBattleSheet } from '@/hooks/useBattleTheme';
import { triggerSound } from '@/hooks/useAudio';
import { SpriteButton } from './ui/SpriteButton';
import { WideSpriteButton } from './ui/WideSpriteButton';
import { Text } from '../ui/Text';
import { DeckNameContext } from './DeckNameContext';
import { LONG_PRESS_MS } from '@/hooks/useLongPress';
import { CardOrPrint } from '@/lib/engine/Card';

export const PHONE_QUERY = '(max-width: 600px)';
const HAND_PADDING = 20;
/** A finger that drifts less than this before LONG_PRESS_MS is still a long press (as in useLongPress). */
const STILL_PX = 8;

export const Hand = memo(function Hand() {
    const battleTheme = useBattleSheet();
    const isPhone = useMediaQuery(PHONE_QUERY) ?? false;
    const isPlayTurn = useFight(fight => fight.turn.side === 'player' && fight.turn.phase === 'play');
    const canDraw = useFight(fight => fight.turn.side === 'player' && fight.turn.phase === 'draw');
    const realHand = useFight(fight => fight.hands.player);
    const handSize = useFight(fight => fight.players.player.handSize);
    // Watchers get no cards, only a count: show that many backs
    const hidden = realHand.length < handSize;
    const hand = useMemo<CardOrPrint[]>(() => hidden ? Array.from({ length: handSize }, () => ({
        print: 'squirrel',
        state: { health: 0, power: 0, sigils: [], flipped: true },
    })) : realHand, [hidden, handSize, realHand]);
    const deckCounts = [
        useFight(fight => fight.players.player.deckSizes.main),
        useFight(fight => fight.players.player.deckSizes.side),
    ];
    const deckName = useContext(DeckNameContext);
    const [pending] = useClientProp('pending');
    const [hammering, setHammering] = useClientProp('hammering');
    const [selected, setSelected] = useHolding();
    const { sendAction, sendResponse } = useClientActions();

    const choiceDeck = useFight(fight => {
        if (fight.waitingFor?.side !== 'player') return null;
        if (fight.waitingFor.req.type !== 'chooseDraw') return null;
        return fight.decks.player[fight.waitingFor.req.deck];
    });
    const choiceIdxs = useFight(fight => {
        if (fight.waitingFor?.side !== 'player') return null;
        if (fight.waitingFor.req.type !== 'chooseDraw') return null;
        return fight.waitingFor.req.choices;
    });
    const choices = useMemo(() => {
        if (!choiceDeck || !choiceIdxs?.length) return null;
        return choiceIdxs.map(idx => ({ print: choiceDeck[idx] }));
    }, [choiceDeck, choiceIdxs]);
    const canPlay = isPlayTurn && !choices && !hidden;

    // The scrub already handled the touch; the click the browser sends after it must not toggle again.
    const touchHandledAt = useRef(0);
    const onCardClick = useCallback((i: number) => {
        if (!canPlay) return;
        if (performance.now() - touchHandledAt.current < 600) return;
        setSelected(selected === i ? null : i);
    }, [canPlay, setSelected, selected]);
    const draw = (deck: DeckType) => {
        if (!canDraw) return;
        setSelected(null);
        sendAction('draw', { deck });
    };
    const chooseDraw = (i: number) => {
        if (!choiceIdxs) return;
        sendResponse('chooseDraw', { idx: choiceIdxs[i] });
    };
    const onRing = () => {
        sendAction('bellRing', {});
    };
    const onHammerToggle = () => {
        setHammering(!hammering);
        if (!hammering) triggerSound('select');
    };

    // Phones: touch the hand and drag across it to raise the card under the finger, let go to pick it.
    // The browser keeps a touch pointer captured to the element it started on, so moves keep bubbling here
    // (and to the card's own long-press handler) even off the hand.
    const cardsRef = useRef<HTMLDivElement>(null);
    const scrub = useRef<{ id: number, start: number, x: number, y: number, moved: boolean, still: boolean, time: number } | null>(null);
    const [peek, setPeek] = useState<number | null>(null);
    // Index from the fan's resting layout (centered row, each card nudged by dxMid * overlap),
    // not live rects, which the raised card and enter/exit animations distort.
    const cardAt = (x: number) => {
        const container = cardsRef.current;
        const n = hand.length;
        if (!container || !n) return null;
        const rect = container.getBoundingClientRect();
        // offsetWidth ignores transforms; the widest child skips cards still growing in or shrinking out.
        const cardW = Math.max(0, ...Array.from(container.children, el => (el as HTMLElement).offsetWidth));
        if (!cardW) return null;
        const pad = HAND_PADDING * cardW / 44;
        const overlap = n > 1 ? Math.max(0, (cardW * n - rect.width + pad) / (n - 1)) : 0;
        const step = cardW - overlap;
        const total = cardW + step * (n - 1);
        const left0 = rect.left + (rect.width - total) / 2;
        return Math.min(n - 1, Math.max(0, Math.floor((x - left0) / step)));
    };
    const onScrubDown = (event: PointerEvent<HTMLDivElement>) => {
        if (event.pointerType !== 'touch' || !canPlay || choices || !hand.length) return;
        const i = cardAt(event.clientX);
        if (i == null) return;
        scrub.current = { id: event.pointerId, start: i, x: event.clientX, y: event.clientY, moved: false, still: true, time: performance.now() };
        setPeek(i);
    };
    const onScrubMove = (event: PointerEvent<HTMLDivElement>) => {
        const s = scrub.current;
        if (!s || s.id !== event.pointerId) return;
        if (Math.hypot(event.clientX - s.x, event.clientY - s.y) > STILL_PX) s.still = false;
        const i = cardAt(event.clientX);
        if (i != null && i !== peek) {
            s.moved = true;
            setPeek(i);
            triggerSound('blip');
        }
    };
    const onScrubUp = (event: PointerEvent<HTMLDivElement>) => {
        const s = scrub.current;
        if (!s || s.id !== event.pointerId) return;
        scrub.current = null;
        setPeek(null);
        touchHandledAt.current = performance.now();
        // A held, still finger is a long press (the rulebook), not a pick.
        if (s.still && performance.now() - s.time >= LONG_PRESS_MS) return;
        const i = cardAt(event.clientX) ?? s.start;
        if (!s.moved && i === selected) setSelected(null);
        else setSelected(i);
    };
    const onScrubCancel = (event: PointerEvent<HTMLDivElement>) => {
        if (scrub.current?.id !== event.pointerId) return;
        scrub.current = null;
        setPeek(null);
    };

    return <div className={classNames(styles.hand, {
        [styles.canDraw]: canDraw,
        [styles.choosing]: !!choices,
    })} data-hover-target>
        <div
            className={styles.cardsArea}
            onPointerDown={onScrubDown}
            onPointerMove={onScrubMove}
            onPointerUp={onScrubUp}
            onPointerCancel={onScrubCancel}
            onLostPointerCapture={onScrubCancel}
        >
            <CardSelection
                ref={cardsRef}
                padding={HAND_PADDING}
                cards={hand}
                disabled={!canPlay}
                value={peek == null ? selected : null}
                peek={peek}
                onSelect={onCardClick}
            />
        </div>
        <div className={styles.dock}>
            <div className={classNames(styles.decks, {
                [styles.noDraw]: !canDraw || pending,
            })}>
                <div className={styles.deck} data-hover-target onClick={() => draw('main')} aria-label={`Draw from your deck, ${deckCounts[0]} left`}>
                    <Sprite sheet={Spritesheets.cards} name="common_back" />
                    <HoverBorder color="--ui" />
                    <DeckLabel name="Main" n={deckCounts[0]} />
                </div>
                <div className={styles.deck} data-hover-target onClick={() => draw('side')} aria-label={`Draw from your side deck, ${deckCounts[1]} left`}>
                    <Sprite sheet={Spritesheets.cards} name="common_back" />
                    <HoverBorder color="--ui" />
                    <DeckLabel name="Side" n={deckCounts[1]} />
                </div>
            </div>
            <div className={styles.buttons}>
                <SpriteButton sheet={battleTheme} name="bell" disabled={!isPlayTurn || !!choices} onClick={onRing} />
                <WideSpriteButton className={styles.hammer} sheet={battleTheme} name="hammer" cap={3} disabled={!isPlayTurn || !!choices} selected={hammering} onClick={onHammerToggle} />
            </div>
        </div>
        {choices && (
            <div className={styles.choices}>
                <div className={styles.choicesHeader}>
                    <Text>{deckName ?? 'Your deck'}</Text>
                    <Text>{`${choices.length} ${choices.length === 1 ? 'card' : 'cards'}`}</Text>
                </div>
                <CardSelection
                    className={styles.choiceCards}
                    cards={choices}
                    onSelect={chooseDraw}
                    prompt
                    grid={isPhone}
                />
            </div>
        )}
    </div>;
});

/** Names a draw pile and counts its cards, along the bottom of the card back. */
function DeckLabel({ name, n }: { name: string, n: number }) {
    return <div className={styles.deckLabel}>
        <Text>{name}</Text>
        <Text>{n}</Text>
    </div>;
}
