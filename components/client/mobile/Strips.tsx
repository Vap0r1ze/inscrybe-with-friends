import styles from './Strips.module.css';
import classNames from 'classnames';
import { memo, useState } from 'react';
import { useClient, useFight } from '@/hooks/useClientStore';
import { CardSprite } from '@/components/sprites/CardSprite';
import { rulesets } from '@/lib/defs/prints';
import { Card } from '@/lib/engine/Card';
import { useBattleSheet } from '@/hooks/useBattleTheme';
import { SpriteBorder } from '@/components/ui/SpriteBorder';
import { Sprite } from '@/components/sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { Text } from '@/components/ui/Text';
import { useReplay } from '../ReplayContext';
import { useWatching } from '../WatchContext';
import { Avatar } from '@/components/ui/Avatar';
import { Fight, FightSide, getMover } from '@/lib/engine/Fight';
import { Lives } from '../ui/Lives';
import { Status } from '../ui/Status';
import { ScoreDial } from '../ui/ScoreDial';

/** Phone layout: the opponent's lives, status and hand count, on the board's left wood floating in from the right. */
export const OpponentStrip = memo(function OpponentStrip() {
    const sheet = useBattleSheet();
    const replay = useReplay();
    const handSize = useFight(fight => fight.players.opposing.handSize);
    const seen = useFight(fight => (fight as Partial<Fight<FightSide>>).hands?.opposing);

    return <section className={styles.strip} aria-label="Opponent">
        <WatchedAvatar side="opposing" />
        <SpriteBorder className={`${styles.panel} ${styles.opposing}`} sheet={sheet} name="boardLeft" slice={[13, 0, 13, 14]}>
            <div className={styles.lives}><Lives side="opposing" /></div>
            <Status className={styles.status} side="opposing" />
            {!replay && seen && <SeenHand cards={seen} />}
            {!replay && !seen && <div className={styles.hand} aria-label={`Opponent hand: ${handSize} cards`}>
                <div className={styles.handBack}><Sprite sheet={Spritesheets.cards} name="common_back" /></div>
                <Badge n={handSize} className={styles.handBadge} />
            </div>}
        </SpriteBorder>
    </section>;
});

function SeenHand({ cards }: { cards: Card[] }) {
    const [open, setOpen] = useState(false);
    const ruleset = useFight(fight => fight.opts.ruleset);
    const name = useClient(true, client => client.opponent?.name);
    const { prints } = rulesets[ruleset];
    const count = `${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`;
    const sprite = (card: Card) => <CardSprite print={prints[card.print]} ruleset={ruleset} state={card.state} />;
    const top = cards.at(-1);

    return <>
        <button className={classNames(styles.hand, styles.seenHand)} aria-label={`See your opponent's hand: ${count}`} aria-expanded={open} onClick={() => setOpen(true)}>
            <div className={styles.handBack}>{top && sprite(top)}</div>
            <div className={styles.seenBadge}><Sprite sheet={Spritesheets.icons} name="eye" /><Text size={10}>{cards.length}</Text></div>
        </button>
        {open && <div className={styles.sheetBackdrop} onClick={() => setOpen(false)}>
            <div className={styles.sheet} onClick={event => event.stopPropagation()}>
                <div className={styles.sheetHeader}>
                    <Text size={11}>{name ? `${name}'s hand` : 'Their hand'}</Text>
                    <Text size={11}>{count}</Text>
                </div>
                <div className={styles.sheetCards}>
                    {cards.map((card, i) => <div key={i}>{sprite(card)}</div>)}
                </div>
            </div>
        </div>}
    </>;
}

/** Phone layout: your lives, status and the score dial, on the board's right wood floating in from the left. */
export const PlayerStrip = memo(function PlayerStrip() {
    const sheet = useBattleSheet();
    const points = useFight(fight => fight.points);

    return <section className={styles.strip} aria-label="You">
        <SpriteBorder className={`${styles.panel} ${styles.player}`} sheet={sheet} name="boardRight" slice={[13, 14, 13, 0]}>
            <div className={styles.lives}><Lives side="player" /></div>
            <Status className={styles.status} side="player" />
            <ScoreDial left={points.opposing} right={points.player} />
        </SpriteBorder>
        <WatchedAvatar side="player" />
    </section>;
});

/** Fills the dark end of a strip with whose it is, matching the names in the dock. */
function WatchedAvatar({ side }: { side: FightSide }) {
    const player = useWatching()?.[side];
    const onTurn = useFight(fight => getMover({ fight }) === side);
    if (!player) return null;
    return <div className={classNames(styles.watched, { [styles.onTurn]: onTurn })}>
        <Avatar name={player.name} userId={player.id} size={22} light tooltip />
    </div>;
}

export function Badge({ n, className }: { n: number, className?: string }) {
    return <div className={`${styles.badge} ${className ?? ''}`}><Text>{n}</Text></div>;
}
