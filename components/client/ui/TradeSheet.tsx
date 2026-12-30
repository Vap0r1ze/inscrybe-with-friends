import styles from './TradeSheet.module.css';
import cursors from '@/styles/cursors.module.css';
import { CardSprite } from '@/components/sprites/CardSprite';
import { HoverBorder } from '@/components/ui/HoverBorder';
import { Text } from '@/components/ui/Text';
import { triggerSound } from '@/hooks/useAudio';
import { useFight } from '@/hooks/useClientStore';
import { rulesets } from '@/lib/defs/prints';
import { Asker } from '@/lib/engine/Actions';
import { Card } from '@/lib/engine/Card';
import { PickPrompt } from './PickPrompt';

export interface TradeSheetProps {
    asker: Asker;
    card: Card;
    choices: number[];
    phone: boolean;
    onBack: () => void;
    onChoose: (idx: number) => void;
}
export function TradeSheet({ asker, card, choices, phone, onBack, onChoose }: TradeSheetProps) {
    const ruleset = useFight(fight => fight.opts.ruleset);
    const deck = useFight(fight => fight.decks.player.main);
    const { prints } = rulesets[ruleset];
    const groups = new Map<string, number[]>();
    for (const idx of choices) groups.set(deck[idx], [...groups.get(deck[idx]) ?? [], idx]);

    return <div className={styles.sheet}>
        <PickPrompt asker={asker} text={phone ? 'Choose the Mox you get' : 'Choose the Mox you get from your deck'} tall={phone} />
        <div className={styles.panel}>
            <div className={`${styles.give} ${cursors.clickable}`} data-tooltip="Give another card" onClick={onBack}>
                <div className={styles.given}><CardSprite print={prints[card.print]} ruleset={ruleset} state={card.state} /></div>
                <Text size={10}>You give</Text>
            </div>
            <div className={styles.divider} />
            <div className={styles.cards}>
                {[...groups].map(([print, idxs]) => <div
                    key={print}
                    className={`${styles.card} ${cursors.clickable}`}
                    data-hover-target
                    data-hover-blip
                    onClick={() => {
                        triggerSound('blip');
                        onChoose(idxs[0]);
                    }}
                >
                    <CardSprite print={prints[print]} ruleset={ruleset} />
                    {idxs.length > 1 && <div className={styles.copies}><Text size={10}>{`x${idxs.length}`}</Text></div>}
                    <HoverBorder color="--ui" />
                </div>)}
            </div>
        </div>
    </div>;
}
