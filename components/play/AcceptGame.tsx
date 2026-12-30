import { ReactNode } from 'react';
import { useRouter } from 'next/router';
import { Button } from '@/components/inputs/Button';
import { DeckPicker, DeckProblems } from '@/components/play/DeckPicker';
import { ChangedSettings } from '@/components/play/GameSettings';
import { Text } from '@/components/ui/Text';
import { useDeckPick } from '@/hooks/useDeckPick';
import type { GameSettings } from '@/lib/gameSettings';
import { trpc } from '@/lib/trpc';

interface AcceptGameProps {
    code: string;
    ruleset?: string;
    settings: GameSettings;
    lastDeckId?: string | null;
    label: string;
    buttonClass: string;
    errorClass: string;
    children?: ReactNode;
}
export function AcceptGame({ code, ruleset, settings, lastDeckId, label, buttonClass, errorClass, children }: AcceptGameProps) {
    const router = useRouter();
    const decks = useDeckPick(ruleset, lastDeckId, settings.deckRestrictions);
    const { deckId, problems } = decks;
    const accept = trpc.challenges.accept.useMutation({
        onSuccess: ({ gameId }) => router.push(`/play/game/${gameId}`),
    });

    return <>
        <ChangedSettings settings={settings} ruleset={ruleset} />
        <Text size={12}>Your deck</Text>
        <DeckPicker decks={decks} filtered />
        <DeckProblems problems={problems} />
        <Button
            className={buttonClass}
            onClick={() => deckId && accept.mutate({ code, deckId })}
            disabled={!deckId || !!problems.length || accept.isPending}
        >
            <Text size={12}>{label}</Text>
        </Button>
        {children}
        {accept.error && <Text size={12} className={errorClass}>{accept.error.message}</Text>}
    </>;
}
