import { useFight } from '@/hooks/useClientStore';
import { Fight, FightSide } from '@/lib/engine/Fight';
import { memo } from 'react';
import classNames from 'classnames';
import styles from './HiddenHand.module.css';
import { CardSelection } from '../animations/CardSelection';
import { CardOrPrint } from '@/lib/engine/Card';
import { useCardScrub } from '@/hooks/useCardScrub';

export type HiddenHandProps = {
    side: FightSide
    /** Use the whole width, and spread past it while a card is hovered. */
    fill?: boolean
};
export const HiddenHand = memo(function HiddenHand({ side, fill }: HiddenHandProps) {
    const handSize = useFight(fight => fight.players[side].handSize);
    // Only replays know the other side's cards
    const known = useFight(fight => (fight as Fight<FightSide>).hands[side]);

    const dummyCards = Array.from<unknown, CardOrPrint>({ length: handSize }, () => ({
        print: 'squirrel',
        state: {
            health: 0,
            power: 0,
            sigils: [],
            flipped: true,
        },
    }));

    const cards = known ?? dummyCards;
    const padding = fill ? 0 : 20;
    const { ref, peek, handlers } = useCardScrub({ count: cards.length, padding, enabled: !!known });

    return <div className={classNames(styles.hiddenHand, { [styles.fill]: fill, [styles.known]: known })} {...handlers}>
        <CardSelection ref={ref} cards={cards} padding={padding} peek={peek} peekDown />
    </div>;
});
