import styles from './HauntedSpace.module.css';
import { SigilButton } from '@/components/inputs/SigilButton';
import { SigilSprite } from '@/components/sprites/SigilSprite';
import { Sprite } from '@/components/sprites/Sprite';
import { RulebookSpot } from '@/components/ui/RulebookSpot';
import { useBattleSheet } from '@/hooks/useBattleTheme';
import { Sigil, sigilInfos } from '@/lib/defs/sigils';

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

export function HauntedSpace({ sigils }: { sigils: Sigil[] }) {
    const sheet = useBattleSheet();
    const names = listFormat.format(sigils.map(sigil => sigilInfos[sigil].name));
    return <div className={styles.haunted} data-tooltip={`Haunted: the next card gains ${names}`}>
        <div className={styles.space}><Sprite className={styles.ghost} sheet={sheet} name="slot" /></div>
        <div className={styles.sigils}>
            {sigils.map((sigil, i) => <RulebookSpot key={i} className={styles.sigil} tag={`sigil:${sigil}`}>
                {sigil.startsWith('activated') ? <SigilButton sigil={sigil} /> : <SigilSprite sigil={sigil} />}
            </RulebookSpot>)}
        </div>
    </div>;
}
