import styles from './PickPrompt.module.css';
import { SigilSprite } from '@/components/sprites/SigilSprite';
import { Text } from '@/components/ui/Text';
import { useFight } from '@/hooks/useClientStore';
import { sigilInfos } from '@/lib/defs/sigils';
import { Asker } from '@/lib/engine/Actions';
import { useReplay } from '../ReplayContext';
import { useWatching } from '../WatchContext';

export function useAsker(): Asker | null {
    const watching = useWatching();
    const replay = useReplay();
    const viewOnly = !!watching || !!replay;
    return useFight(({ waitingFor }) => {
        if (viewOnly || waitingFor?.side !== 'player' || waitingFor.req.type === 'chooseDraw') return null;
        return waitingFor.by ?? null;
    });
}

export interface PickPromptProps {
    asker: Asker;
    text?: string;
    tall?: boolean;
}
export function PickPrompt({ asker: { sigil, count }, text, tall }: PickPromptProps) {
    const { name, prompt } = sigilInfos[sigil];
    const nth = count && `${count[0]} of ${count[1]}`;
    const message = text ?? prompt ?? 'Choose a space';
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
