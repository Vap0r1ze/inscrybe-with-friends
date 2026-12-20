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
import { Badge } from './mobile/Strips';
import { DeckNameContext } from './DeckNameContext';

export const PHONE_QUERY = '(max-width: 600px)';
const SCRUB_START_PX = 8;

export const Hand = memo(function Hand() {
    const battleTheme = useBattleSheet();
    const isPhone = useMediaQuery(PHONE_QUERY) ?? false;
    const isPlayTurn = useFight(fight => fight.turn.side === 'player' && fight.turn.phase === 'play');
    const canDraw = useFight(fight => fight.turn.side === 'player' && fight.turn.phase === 'draw');
    const hand = useFight(fight => fight.hands.player);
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
        if (!choiceDeck || !choiceIdxs) return null;
        return choiceIdxs.map(idx => ({ print: choiceDeck[idx] }));
    }, [choiceDeck, choiceIdxs]);
    const canPlay = isPlayTurn && !choices;

    const onCardClick = useCallback((i: number) => {
        if (!canPlay) return;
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

    // Phones: hold and drag across the hand to raise the card under the finger, let go to pick it.
    const cardsRef = useRef<HTMLDivElement>(null);
    const scrubStart = useRef<{ x: number, y: number, id: number, active: boolean } | null>(null);
    const [peek, setPeek] = useState<number | null>(null);
    const cardAt = (x: number) => {
        const cards = Array.from(cardsRef.current?.children ?? []);
        let found = 0;
        cards.forEach((card, i) => {
            if (card.getBoundingClientRect().left <= x) found = i;
        });
        return cards.length ? found : null;
    };
    const onScrubDown = (event: PointerEvent<HTMLDivElement>) => {
        if (event.pointerType !== 'touch' || choices) return;
        scrubStart.current = { x: event.clientX, y: event.clientY, id: event.pointerId, active: false };
    };
    const onScrubMove = (event: PointerEvent<HTMLDivElement>) => {
        const start = scrubStart.current;
        if (!start || start.id !== event.pointerId) return;
        if (!start.active) {
            if (Math.abs(event.clientX - start.x) < SCRUB_START_PX) return;
            start.active = true;
            event.currentTarget.setPointerCapture(event.pointerId);
        }
        const i = cardAt(event.clientX);
        if (i !== peek) {
            setPeek(i);
            if (i != null) triggerSound('blip');
        }
    };
    const onScrubEnd = (event: PointerEvent<HTMLDivElement>) => {
        const start = scrubStart.current;
        scrubStart.current = null;
        if (!start?.active) return;
        if (event.type === 'pointerup' && peek != null && canPlay) setSelected(peek);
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
            onPointerUp={onScrubEnd}
            onPointerCancel={onScrubEnd}
        >
            <CardSelection
                ref={cardsRef}
                padding={20}
                cards={hand}
                disabled={!canPlay}
                value={selected}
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
                    <Badge n={deckCounts[0]} className={styles.deckBadge} />
                </div>
                <div className={styles.deck} data-hover-target onClick={() => draw('side')} aria-label={`Draw from your side deck, ${deckCounts[1]} left`}>
                    <Sprite sheet={Spritesheets.cards} name="common_back" />
                    <HoverBorder color="--ui" />
                    <Badge n={deckCounts[1]} className={styles.deckBadge} />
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
