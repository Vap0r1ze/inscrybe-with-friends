import styles from './Hand.module.css';
import { isCatchingUp, useClient, useClientActions, useClientProp, useFight, useHasSide, useHolding } from '@/hooks/useClientStore';
import classNames from 'classnames';
import { HoverBorder } from '../ui/HoverBorder';
import { ReactNode, memo, useCallback, useContext, useMemo } from 'react';
import { Sprite } from '../sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { DeckType } from '@/lib/engine/Deck';
import { CardSelection } from './animations/CardSelection';
import { useMediaQuery } from '@mantine/hooks';
import { PHONE_QUERY } from '@/hooks/useSettings';
import { useBattleSheet } from '@/hooks/useBattleTheme';
import { SpriteButton } from './ui/SpriteButton';
import { WideSpriteButton } from './ui/WideSpriteButton';
import { Text } from '../ui/Text';
import { DeckNameContext } from './DeckNameContext';
import { useCardScrub } from '@/hooks/useCardScrub';
import { useTurnButtons } from '@/hooks/useTurnButtons';
import { CardOrPrint } from '@/lib/engine/Card';
import { useReplay } from './ReplayContext';
import { Piles } from './ui/Piles';
import { PlayerPlates } from './ui/PlayerPlates';
import { useWatching } from './WatchContext';

const HAND_PADDING = 20;

export interface HandProps {
    /** The game is over, so there's nothing left to draw for. */
    ended?: boolean
    /** Shown along the top of the hand. */
    notice?: ReactNode
}
export const Hand = memo(function Hand({ ended = false, notice }: HandProps) {
    const battleTheme = useBattleSheet();
    const replay = useReplay();
    const watching = useWatching();
    const isPhone = useMediaQuery(PHONE_QUERY) ?? false;
    const isPlayTurn = useFight(fight => fight.turn.side === 'player' && fight.turn.phase === 'play');
    // The draw phase can pass by in the middle of a packet (the opening deal does this), so wait for the last event
    const caughtUp = useClient(true, client => !isCatchingUp(client));
    const isDrawTurn = useFight(fight => fight.turn.side === 'player' && fight.turn.phase === 'draw');
    const canDraw = isDrawTurn && caughtUp && !ended && !watching;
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
    const hasSide = useHasSide('player');
    const deckName = useContext(DeckNameContext);
    const [pending] = useClientProp('pending');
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

    const draw = (deck: DeckType) => {
        if (!canDraw) return;
        setSelected(null);
        sendAction('draw', { deck });
    };
    const chooseDraw = (i: number) => {
        if (!choiceIdxs) return;
        sendResponse('chooseDraw', { idx: choiceIdxs[i] });
    };
    const turnButtons = useTurnButtons();

    // Phones: touch the hand and drag across it to raise the card under the finger, let go to pick it.
    const scrubber = useCardScrub({
        count: hand.length,
        padding: HAND_PADDING,
        enabled: !!replay || (canPlay && !choices),
        onPick: replay ? undefined : (i, moved) => setSelected(!moved && i === selected ? null : i),
    });
    const { peek, justScrubbed } = scrubber;
    const onCardClick = useCallback((i: number) => {
        if (!canPlay) return;
        if (justScrubbed()) return;
        setSelected(selected === i ? null : i);
    }, [canPlay, setSelected, selected, justScrubbed]);

    if (replay) return <div className={classNames(styles.hand, styles.replay)}>
        <div className={styles.cardsArea} {...scrubber.handlers}>
            <CardSelection ref={scrubber.ref} padding={HAND_PADDING} cards={hand} peek={peek} />
        </div>
        <Piles side="player" className={styles.replayPiles} />
    </div>;

    return <div className={classNames(styles.hand, {
        [styles.canDraw]: canDraw,
        [styles.choosing]: !!choices,
    })} data-hover-target>
        <div
            className={styles.cardsArea}
            {...scrubber.handlers}
        >
            <CardSelection
                ref={scrubber.ref}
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
                [styles.onePile]: !hasSide,
            })}>
                <div className={styles.deck} data-hover-target onClick={() => draw('main')} aria-label={`Draw from your deck, ${deckCounts[0]} left`}>
                    <Sprite sheet={Spritesheets.cards} name="common_back" />
                    <HoverBorder color="--ui" />
                    <DeckLabel name={hasSide ? 'Main' : 'Deck'} n={deckCounts[0]} />
                </div>
                {hasSide && <div className={styles.deck} data-hover-target onClick={() => draw('side')} aria-label={`Draw from your side deck, ${deckCounts[1]} left`}>
                    <Sprite sheet={Spritesheets.cards} name="common_back" />
                    <HoverBorder color="--ui" />
                    <DeckLabel name="Side" n={deckCounts[1]} />
                </div>}
            </div>
            {watching ? <PlayerPlates className={styles.plates} /> : <div className={styles.buttons}>
                <SpriteButton sheet={battleTheme} name="bell" disabled={!turnButtons.enabled} onClick={turnButtons.ringBell} />
                <WideSpriteButton className={styles.hammer} sheet={battleTheme} name="hammer" cap={3} disabled={!turnButtons.canHammer} selected={turnButtons.hammering} onClick={turnButtons.toggleHammer} />
            </div>}
        </div>
        {notice && !choices && <div className={styles.notice}>{notice}</div>}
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
