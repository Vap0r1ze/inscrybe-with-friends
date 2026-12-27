import styles from './DeckPicker.module.css';
import classNames from 'classnames';
import Link from 'next/link';
import { Button } from '@/components/inputs/Button';
import { Text } from '@/components/ui/Text';
import type { useDeckPick } from '@/hooks/useDeckPick';

interface DeckPickerProps {
    /** From useDeckPick */
    decks: ReturnType<typeof useDeckPick>;
    /** Only decks for some rules are offered, so you may have others */
    filtered?: boolean;
}
/** Your decks as tiles, to pick the one you'll play with. */
export function DeckPicker({ decks: { decks, deckId, pick, isFetched }, filtered }: DeckPickerProps) {
    return <div className={styles.decks}>
        {decks.map(deck => (
            <Button
                key={deck.id}
                className={classNames(styles.deck, { [styles.picked]: deck.id === deckId })}
                onClick={() => pick(deck.id)}
            >
                <span className={styles.icon}>
                    <span className={classNames(styles.count, { [styles.invalid]: deck.problems.length })}><Text size={7}>{deck.cards.main.length}</Text></span>
                </span>
                <Text className={styles.name}>{deck.name}</Text>
            </Button>
        ))}
        {isFetched && !decks.length && <Text size={12} className={styles.empty}>
            {filtered && 'No decks for these rules.\n'}
            <Link className={styles.link} href="/play/edit-decks">Make a deck in Edit Decks</Link> first
        </Text>}
    </div>;
}

/** Why the picked deck can't be played, if it can't. */
export function DeckProblems({ problems }: Pick<ReturnType<typeof useDeckPick>, 'problems'>) {
    if (!problems.length) return null;
    return <div role="status">
        <Text size={12}>This deck can&apos;t be played yet:</Text>
        {problems.map(({ message }) => <div key={message}>
            <Text size={12} className={styles.problem}>{message}</Text>
        </div>)}
    </div>;
}
