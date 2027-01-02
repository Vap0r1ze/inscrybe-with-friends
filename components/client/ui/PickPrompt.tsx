import styles from './PickPrompt.module.css';
import { SigilSprite } from '@/components/sprites/SigilSprite';
import { Text } from '@/components/ui/Text';
import { useEffect, useRef } from 'react';
import { useClient, useFight } from '@/hooks/useClient';
import { getNextAsker } from '@/hooks/useClientStore';
import { useRelocate } from '@/hooks/useRelocate';
import { useViewOnly } from '@/hooks/useViewOnly';
import { rulesets } from '@/lib/defs/prints';
import { sigilInfos } from '@/lib/defs/sigils';
import { Asker } from '@/lib/engine/Actions';

export function useAsker(): Asker | null {
    const viewOnly = useViewOnly();
    return useFight(({ waitingFor }) => {
        if (viewOnly || waitingFor?.side !== 'player' || waitingFor.req.type === 'chooseDraw') return null;
        return waitingFor.by ?? null;
    });
}

export function usePrompt(): Asker | null {
    const viewOnly = useViewOnly();
    const asker = useAsker();
    const next = useClient(true, client => viewOnly ? null : getNextAsker(client));
    const wasUp = useRef(false);
    const prompt = asker ?? (wasUp.current ? next : null);
    useEffect(() => {
        wasUp.current = !!prompt;
    }, [prompt]);
    return prompt;
}

export interface PickPromptProps {
    asker: Asker;
    text?: string;
    tall?: boolean;
}
export function PickPrompt({ asker: { sigil, count }, text, tall }: PickPromptProps) {
    const { name, prompt } = sigilInfos[sigil];
    const nth = count && `${count[0]} of ${count[1]}`;
    const { req, card } = useRelocate();
    const moving = useFight(fight => {
        if (!req || card == null) return null;
        const [side, lane] = req.cards[card];
        return rulesets[fight.opts.ruleset].prints[fight.field[side][lane]?.print ?? '']?.name ?? null;
    });
    const message = text ?? (moving ? `Choose a space for ${moving}` : prompt ?? 'Choose a space');
    const icon = <div className={styles.icon}><SigilSprite sigil={sigil} /></div>;

    if (tall) return <div className={`${styles.prompt} ${styles.tall}`} role="status">
        {icon}
        <div className={styles.lines}>
            <Text size={9} className={styles.name}>{name}{nth && `  ${nth}`}</Text>
            <Text size={11}>{message}</Text>
        </div>
    </div>;
    return <div className={styles.prompt} role="status">
        {icon}
        <span className={styles.chip}><Text size={10}>{name}</Text></span>
        <Text size={11}>{message}</Text>
        {nth && <span className={styles.count}><Text size={10}>{nth}</Text></span>}
    </div>;
}
