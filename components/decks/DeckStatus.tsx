import styles from '@/pages/play/edit-decks.module.css';
import classNames from 'classnames';
import { Text } from '@/components/ui/Text';
import { DeckProblem, countRares, getTemples } from '@/lib/defs/deckRules';
import { RulesetId, rulesets } from '@/lib/defs/prints';
import { DeckCards } from '@/lib/engine/Deck';

const COUNTED: DeckProblem['type'][] = ['cards', 'rares', 'temples'];

/** Whether the deck can be played, with how it stands on each of the ruleset's deck rules. */
export function DeckStatus({ deck, ruleset, problems }: { deck: DeckCards, ruleset: RulesetId, problems: DeckProblem[] }) {
    const { name, deckRules } = rulesets[ruleset];
    const { minCards, maxCards, maxRares, maxTemples } = deckRules;
    const temples = getTemples(ruleset, deck.main).length;
    const has = (type: DeckProblem['type']) => problems.some(p => p.type === type);
    const failed = (type: DeckProblem['type']) => classNames({ [styles.failed]: has(type) });
    return <div className={styles.status} role="status">
        <span className={classNames(styles.verdict, { [styles.invalid]: problems.length })}>
            <Text size={10}>{problems.length ? 'Invalid' : 'Valid'}</Text>
        </span>
        <Text size={10}>{name}</Text>
        <Text size={10} className={failed('cards')}>{deck.main.length} cards ({minCards} to {maxCards})</Text>
        <Text size={10} className={failed('rares')}>{countRares(ruleset, deck)} rares (max {maxRares})</Text>
        {maxTemples != null && <Text size={10} className={failed('temples')}>{temples} temple{temples === 1 ? '' : 's'} (max {maxTemples})</Text>}
        {problems.filter(p => !COUNTED.includes(p.type)).map(({ message }) => (
            <Text key={message} size={10} className={styles.failed}>{message}</Text>
        ))}
    </div>;
}
