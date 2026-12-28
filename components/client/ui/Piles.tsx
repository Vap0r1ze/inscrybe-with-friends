import styles from './Piles.module.css';
import classNames from 'classnames';
import { useFight, useHasSide } from '@/hooks/useClientStore';
import { FightSide } from '@/lib/engine/Fight';
import { Sprite } from '@/components/sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { Text } from '@/components/ui/Text';
import { useReplay } from '../ReplayContext';

/** One side's draw piles with the cards left in each, to look at only. */
export function Piles({ side, className }: { side: FightSide, className?: string }) {
    const replay = useReplay();
    const name = replay?.names[side];
    const main = useFight(fight => fight.players[side].deckSizes.main);
    const sideDeck = useFight(fight => fight.players[side].deckSizes.side);
    const hasSide = useHasSide(side);
    return <div className={classNames(styles.piles, className)}>
        {name && <div className={styles.name}><Text className={styles.nameText} outline="var(--flow)">{name}</Text></div>}
        {(replay?.piles[side] ?? true) && (hasSide ? [['Main', main], ['Side', sideDeck]] as const : [['Deck', main]] as const).map(([name, n]) => <div key={name} className={styles.pile}>
            <Sprite className={styles.back} sheet={Spritesheets.cards} name="common_back" />
            <div className={styles.label}><Text>{name}</Text><Text>{n}</Text></div>
        </div>)}
    </div>;
}
