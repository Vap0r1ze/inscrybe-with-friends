import styles from './Card.module.css';
import classNames from 'classnames';
import { CSSProperties, memo, ReactNode, useCallback, useContext } from 'react';
import { useShallow } from 'zustand/shallow';
import { CardPrint, CardState, FieldPos, getCardPower, getMaxHealth } from '@/lib/engine/Card';
import { CircuitSlot, getCircuit } from '@/lib/engine/field';
import { CostSprite } from './CostSprite';
import { StatSprite } from './StatSprite';
import { Sprite } from './Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { Sigil } from '@/lib/defs/sigils';
import { openInRulebook } from '@/hooks/useRulebook';
import { SigilButton } from '../inputs/SigilButton';
import { ClientContext, useClientStore } from '@/hooks/useClientStore';
import { rulesets } from '@/lib/defs/prints';
import { useLongPress } from '@/hooks/useLongPress';

const horizonalSigils: Sigil[] = [
    'squirrelStrafe',
    'strafe',
    'strafePush',
];
const verticalSigils: Sigil[] = [
    'detonator',
];
const waterborneSigils: Sigil[] = [
    'waterborne',
    'waterborneTentacle',
];

export interface CardSpriteProps {
    print: CardPrint;
    state?: CardState;
    noCost?: boolean;
    className?: string;
    fieldPos?: FieldPos;
    onActivate?: (sigil: Sigil) => void;
}
export const CardSprite = memo(function CardSprite({
    className,
    print,
    state,
    noCost,
    fieldPos,
    onActivate,
}: CardSpriteProps) {
    const clientId = useContext(ClientContext);
    const [side, lane] = fieldPos ?? [];
    // Only the field card's power and circuit, so other fight changes don't re-render every card
    const [fieldPower, circuitSlot] = useClientStore(useShallow((state): [number | null, CircuitSlot] => {
        const fight = clientId ? state.clients[clientId]?.fight : null;
        if (!fight || side == null || lane == null) return [null, null];
        const { prints } = rulesets[fight.opts.ruleset];
        const power = getCardPower(prints, fight, [side, lane]) ?? null;
        return [power, getCircuit(prints, fight.field[side])[lane]];
    }));
    const portrait = print.portrait ?? 'empty';
    const face = print.face ?? 'common';

    const { rowSigils, stampedSigils } = splitSigils(print.sigils ?? [], state?.sigils);

    let back = 'common_back';
    if ((state?.sigils ?? print.sigils)?.some(sigil => waterborneSigils.includes(sigil))) back = 'submerged_back';

    const isOpposing = fieldPos?.[0] === 'opposing';
    const health = state?.health ?? print.health;
    let power = state?.power ?? print.power;
    const staticPower = power;
    const isDynamicPower = typeof staticPower !== 'number';

    if (fieldPower != null) power = fieldPower;

    const onPowerContextMenu = () => {
        if (isDynamicPower) openInRulebook(`stat:${staticPower}`);
    };

    return <div className={classNames(styles.card, className)} onContextMenu={e => e.preventDefault()}>
        <div className={classNames({
            [styles.content]: true,
            [styles.flipped]: state?.flipped,
        })}>
            <div className={styles.front}>
                <div className={styles.face}>
                    <Sprite sheet={Spritesheets.cards} name={face} />
                </div>
                <RulebookSpot className={styles.portrait} tag={`print:${portrait}`}>
                    <Sprite sheet={Spritesheets.portraits} name={portrait} />
                </RulebookSpot>
                {print.frame && <div className={styles.face}>
                    <Sprite sheet={Spritesheets.cards} name={print.frame} />
                </div>}
                {print.fused && <div className={styles.face}>
                    <Sprite sheet={Spritesheets.cards} name="stitches" />
                </div>}
                {print.conduit && <div className={styles.face}>
                    <Sprite sheet={Spritesheets.cards} name="conduit" />
                </div>}
                {print.conduit && (circuitSlot === 'right' || circuitSlot === 'circuit') && <div className={styles.face}>
                    <Sprite sheet={Spritesheets.cards} name="conduitLeft" />
                </div>}
                {print.conduit && (circuitSlot === 'left' || circuitSlot === 'circuit') && <div className={styles.face}>
                    <Sprite sheet={Spritesheets.cards} name="conduitRight" />
                </div>}
                {print.noSac && <div className={styles.noSac}>
                    <Sprite sheet={Spritesheets.cardMarks} name="noSac" />
                </div>}
                <div className={styles.sigils}>
                    {rowSigils.map(({ sigil, added }, i) => <RulebookSpot key={i} className={classNames(styles.sigil, {
                        [styles.backward]: state?.backward && horizonalSigils.includes(sigil),
                        [styles.upsideDown]: isOpposing && verticalSigils.includes(sigil),
                    })} style={{
                        marginLeft: `${(rowSigils.length % 2) ? 0 : 1}em`,
                        // Keeps an odd row on whole game pixels in the even card
                        marginRight: `${(rowSigils.length % 2) && i === rowSigils.length - 1 ? 1 : 0}em`,
                    }} tag={`sigil:${sigil}`}>
                        {added
                            ? <SigilStamp sigil={sigil} onActivate={onActivate} />
                            : <SigilIcon sigil={sigil} onActivate={onActivate} />}
                    </RulebookSpot>)}
                </div>
                {stampedSigils.length > 0 && <div className={styles.stamps}>
                    {stampedSigils.map((sigil, i) => <RulebookSpot key={i} className={classNames(styles.sigil, {
                        [styles.backward]: state?.backward && horizonalSigils.includes(sigil),
                        [styles.upsideDown]: isOpposing && verticalSigils.includes(sigil),
                    })} tag={`sigil:${sigil}`}>
                        <SigilStamp sigil={sigil} onActivate={onActivate} />
                    </RulebookSpot>)}
                </div>}
                {!noCost && print.cost && <div className={styles.cost}>
                    <CostSprite cost={print.cost} />
                </div>}
                <div className={styles.stats}>
                    <StatSprite className={classNames(styles.stat, {
                        [styles.dynamicStat]: power !== staticPower,
                        [styles.isDynamicStat]: isDynamicPower,
                    })} stat={power} onContextMenu={onPowerContextMenu} />
                    <StatSprite className={classNames(styles.stat, {
                        [styles.warningStat]: health < getMaxHealth(print, state),
                    })} stat={health} />
                </div>
            </div>
            <div className={styles.back}>
                <Sprite sheet={Spritesheets.cards} name={back} />
            </div>
        </div>
    </div>;
});

/**
 * Printed sigils stay in the sigil row. Sigils the card gained during the game are stamped: in the
 * portrait's corner, or in the row when the card has no printed sigil left to show there.
 */
function splitSigils(printed: Sigil[], current?: Sigil[]) {
    if (!current) return { rowSigils: printed.map(sigil => ({ sigil, added: false })), stampedSigils: [] };

    const unclaimed = [...printed];
    const rowSigils: { sigil: Sigil; added: boolean }[] = [];
    const added: Sigil[] = [];
    for (const sigil of current) {
        const idx = unclaimed.indexOf(sigil);
        if (idx === -1) {
            added.push(sigil);
        } else {
            unclaimed.splice(idx, 1);
            rowSigils.push({ sigil, added: false });
        }
    }
    if (rowSigils.length === 0 && added.length) rowSigils.push({ sigil: added.shift()!, added: true });
    return { rowSigils, stampedSigils: added };
}

interface SigilIconProps {
    sigil: Sigil;
    scale?: number;
    onActivate?: (sigil: Sigil) => void;
}
function SigilIcon({ sigil, scale, onActivate }: SigilIconProps) {
    return sigil.startsWith('activated')
        ? <SigilButton sigil={sigil} onClick={() => onActivate?.(sigil)} />
        : <Sprite sheet={Spritesheets.sigils} name={sigil} scale={scale} />;
}

function SigilStamp({ sigil, onActivate }: SigilIconProps) {
    return <div className={styles.stamp}>
        <Sprite className={styles.stampFrame} sheet={Spritesheets.cardMarks} name="stamp" />
        <div className={styles.stampGlyph}>
            <SigilIcon sigil={sigil} scale={0.9} onActivate={onActivate} />
        </div>
    </div>;
}

interface RulebookSpotProps {
    tag: string;
    className?: string;
    style?: CSSProperties;
    children?: ReactNode;
}
/** Part of a card that opens its rulebook entry: right-click with a mouse, hold with a finger. */
function RulebookSpot({ tag, className, style, children }: RulebookSpotProps) {
    const open = useCallback(() => openInRulebook(tag), [tag]);
    const longPress = useLongPress(open);
    return <div className={className} style={style} onContextMenu={open} {...longPress}>
        {children}
    </div>;
}
