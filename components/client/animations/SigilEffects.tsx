import styles from './SigilEffects.module.css';
import { useClientProp } from '@/hooks/useClientStore';
import type { FieldPos } from '@/lib/engine/Card';
import { positions } from '@/lib/engine/utils';

const SHARDS = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'];

export function SigilEffects({ pos }: { pos: FieldPos }) {
    const [animation] = useClientProp('animating');
    if (!animation) return null;
    const { event, timeout } = animation;
    if (event.type === 'newSigil' && event.pos[0] === 'field' && positions.isSameField(event.pos[1], pos)) {
        return <div key={timeout} className={styles.gain} />;
    }
    if (event.type === 'loseSigil' && event.sigil === 'armored' && positions.isSameField(event.pos, pos)) {
        return <div key={timeout} className={styles.break}>
            {SHARDS.map(shard => <div key={shard} className={`${styles.shard} ${styles[shard]}`} />)}
            <div className={styles.hit} />
        </div>;
    }
    return null;
}
