import styles from './Card.module.css';
import classNames from 'classnames';
import { CSSProperties, memo, useContext } from 'react';
import { useShallow } from 'zustand/shallow';
import { CardPrint, CardState, FieldPos, getCardPower, getMaxHealth, getSigilParams } from '@/lib/engine/Card';
import { CircuitSlot, getCircuit } from '@/lib/engine/field';
import { CostSprite } from './CostSprite';
import { StatSprite } from './StatSprite';
import { PortraitSprite } from './PortraitSprite';
import { Sprite } from './Sprite';
import { SigilSprite } from './SigilSprite';
import { Spritesheets } from '@/lib/spritesheets';
import { Sigil } from '@/lib/defs/sigils';
import { isWaterborne, positions } from '@/lib/engine/utils';
import { SigilButton } from '../inputs/SigilButton';
import { RulebookSpot } from '../ui/RulebookSpot';
import { useBattleSheet } from '@/hooks/useBattleTheme';
import { ClientContext } from '@/hooks/useClient';
import { useClientStore } from '@/hooks/useClientStore';
import { ATTACK_IMPACT, SHOT_IMPACT } from '../client/animations/timing';
import { getSigilTag } from '@/lib/rulebook';
import { RulesetId, rulesets } from '@/lib/defs/prints';
import type { Temple } from '@/lib/defs/temples';

const horizonalSigils: Sigil[] = [
    'squirrelStrafe',
    'strafe',
    'strafePush',
    'spinewalker',
    'leapLeaver',
    'rampager',
];
const verticalSigils: Sigil[] = [
    'detonator',
    'detonatorCombat',
];

export interface CardSpriteProps {
    print: CardPrint;
    ruleset: RulesetId;
    state?: CardState;
    noCost?: boolean;
    className?: string;
    fieldPos?: FieldPos;
    onActivate?: (sigil: Sigil) => void;
}
export const CardSprite = memo(function CardSprite({
    className,
    print,
    ruleset,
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
    const shownPortrait = state?.altPortrait && print.altPortrait ? print.altPortrait : portrait;
    const face = print.face ?? 'common';

    const change = useSigilChange(fieldPos);
    const swapping = useStatSwap(fieldPos);
    const hit = useHit(fieldPos);
    const lost = change?.type === 'loseSigil' ? change.sigil : null;
    const gained = change?.type === 'newSigil' ? change.sigil : null;
    const { rowSigils, stampedSigils } = splitSigils(print.sigils ?? [], state?.sigils, lost);
    const allSigils = [...rowSigils, ...stampedSigils];
    const changing = lost ? allSigils.find(sigil => sigil.lost) : gained && allSigils.findLast(({ sigil }) => sigil === gained);
    const makesRoom = rowSigils.length === 2 && rowSigils[1] === changing && !!gained;
    const changeClass = (sigil: ShownSigil) => classNames({
        [styles.gained]: gained && sigil === changing,
        [styles.makingRoom]: makesRoom && sigil === rowSigils[0],
        [styles.lost]: lost && lost !== 'armored' && sigil === changing,
        [styles.falling]: lost === 'armored' && sigil === changing,
    });
    const shields = allSigils.filter(({ sigil }) => sigil === 'armored');

    const paramsOf = (sigil: Sigil) => getSigilParams(rulesets[ruleset], portrait, sigil);

    let back = 'common_back';
    const isSubmerged = fieldPos && state?.flipped;
    if (isSubmerged || isWaterborne(state?.sigils ?? print.sigils ?? [])) back = 'submerged_back';

    const isOpposing = fieldPos?.[0] === 'opposing';
    const health = state?.health ?? print.health;
    let power = state?.power ?? print.power;
    const staticPower = power;
    const isDynamicPower = typeof staticPower !== 'number';

    if (fieldPower != null) power = fieldPower;

    const powerClassName = classNames({
        [styles.dynamicStat]: power !== staticPower,
        [styles.isDynamicStat]: isDynamicPower,
    });

    const renderHealth = (health: number) => <StatSprite className={classNames({
        [styles.warningStat]: health < getMaxHealth(print, state),
    })} stat={health} />;

    const renderSigil = (shown: ShownSigil, key: number, style?: CSSProperties) => {
        const { sigil, added } = shown;
        const icon = { sigil, params: paramsOf(sigil), onActivate };
        return <RulebookSpot key={key} className={classNames(styles.sigil, {
            [styles.backward]: state?.backward && horizonalSigils.includes(sigil),
            [styles.upsideDown]: isOpposing && verticalSigils.includes(sigil),
        })} style={style} tag={getSigilTag(sigil, portrait, print)}>
            <div className={changeClass(shown)}>
                {added ? <SigilStamp {...icon} temple={print.scrybe} /> : <SigilIcon {...icon} />}
            </div>
        </RulebookSpot>;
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
                    <PortraitSprite portrait={shownPortrait} />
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
                {rowSigils.length === 0 && <RulebookSpot className={styles.noSigils} tag={`print:${portrait}`} />}
                <div className={styles.sigils}>
                    {rowSigils.map((shown, i) => renderSigil(shown, i, {
                        marginLeft: `${(rowSigils.length % 2) ? 0 : 1}em`,
                        // Keeps an odd row on whole game pixels in the even card
                        marginRight: `${(rowSigils.length % 2) && i === rowSigils.length - 1 ? 1 : 0}em`,
                    }))}
                </div>
                {stampedSigils.length > 0 && <div className={styles.stamps}>
                    {stampedSigils.map((shown, i) => renderSigil(shown, i))}
                </div>}
                {!noCost && print.cost && <div className={styles.cost}>
                    <CostSprite cost={print.cost} />
                </div>}
                <div className={classNames(styles.stats, { [styles.swapping]: swapping })}>
                    {isDynamicPower
                        ? <RulebookSpot className={powerClassName} tag={`stat:${staticPower}`}>
                            <StatSprite stat={power} />
                        </RulebookSpot>
                        : <StatSprite className={powerClassName} stat={power} />}
                    <div key={hit?.timeout} className={classNames(styles.health, { [styles.hit]: hit, [styles.shot]: hit?.event.type === 'shoot' })} style={IMPACT_VARS}>
                        {hit?.healthBefore != null && renderHealth(hit.healthBefore)}
                        {renderHealth(health)}
                    </div>
                </div>
                {shields.length > 0 && <div className={classNames(styles.shield, { [styles.broken]: shields.every(sigil => sigil.lost) })}>
                    <svg className={styles.glint} viewBox="0 0 44 58" shapeRendering="crispEdges" aria-hidden><path d={GLINT} /></svg>
                </div>}
            </div>
            <div className={styles.back}>
                <Sprite sheet={Spritesheets.cards} name={back} />
            </div>
        </div>
    </div>;
});

const IMPACT_VARS = { '--attack-impact': ATTACK_IMPACT, '--shot-impact': SHOT_IMPACT } as CSSProperties;

const GLINT = Array.from({ length: 58 }, (_, y) => `M${46 - y} ${y}h7v1h-7zM${57 - y} ${y}h2v1h-2z`).join('');

function useSigilChange(fieldPos?: FieldPos) {
    const clientId = useContext(ClientContext);
    return useClientStore(state => {
        const event = clientId && fieldPos ? state.clients[clientId]?.animating?.event : null;
        if (event?.type === 'loseSigil') return positions.isSameField(event.pos, fieldPos!) ? event : null;
        if (event?.type !== 'newSigil' || event.pos[0] !== 'field') return null;
        return positions.isSameField(event.pos[1], fieldPos!) ? event : null;
    });
}

function useHit(fieldPos?: FieldPos) {
    const clientId = useContext(ClientContext);
    return useClientStore(state => {
        const animating = clientId && fieldPos ? state.clients[clientId]?.animating : null;
        if (animating?.healthBefore == null) return null;
        const { event } = animating;
        if (event.type !== 'attack' && event.type !== 'shoot') return null;
        return positions.isSameField(event.to, fieldPos!) ? animating : null;
    });
}

function useStatSwap(fieldPos?: FieldPos) {
    const clientId = useContext(ClientContext);
    return useClientStore(state => {
        const event = clientId && fieldPos ? state.clients[clientId]?.animating?.event : null;
        return event?.type === 'swapStats' && positions.isSameField(event.pos, fieldPos!);
    });
}

interface ShownSigil {
    sigil: Sigil;
    added: boolean;
    lost?: boolean;
}

/**
 * Printed sigils stay in the sigil row. Sigils the card gained during the game are stamped: in the
 * row while it has room beside at most one printed sigil, then in the portrait's corner.
 */
function splitSigils(printed: Sigil[], current: Sigil[] | undefined, lost: Sigil | null): { rowSigils: ShownSigil[], stampedSigils: ShownSigil[] } {
    if (!current) return { rowSigils: printed.map(sigil => ({ sigil, added: false })), stampedSigils: [] };

    const unclaimed = [...printed];
    const rowSigils: ShownSigil[] = [];
    const added: ShownSigil[] = [];
    for (const sigil of current) {
        const idx = unclaimed.indexOf(sigil);
        if (idx === -1) {
            added.push({ sigil, added: true });
        } else {
            unclaimed.splice(idx, 1);
            rowSigils.push({ sigil, added: false });
        }
    }
    if (lost && unclaimed.includes(lost)) rowSigils.splice(printed.indexOf(lost), 0, { sigil: lost, added: false, lost: true });
    else if (lost) added.push({ sigil: lost, added: true, lost: true });
    const hasRoom = rowSigils.length === 0 || rowSigils.length === 1 && !rowSigils[0].sigil.startsWith('activated');
    if (hasRoom && added.length) rowSigils.push(added.shift()!);
    return { rowSigils, stampedSigils: added };
}

interface SigilIconProps {
    sigil: Sigil;
    params?: readonly unknown[];
    scale?: number;
    onActivate?: (sigil: Sigil) => void;
}
function SigilIcon({ sigil, params, scale, onActivate }: SigilIconProps) {
    return sigil.startsWith('activated')
        ? <SigilButton sigil={sigil} params={params} onClick={() => onActivate?.(sigil)} />
        : <SigilSprite sigil={sigil} scale={scale} />;
}

interface SigilStampProps extends SigilIconProps {
    temple?: Temple;
}
function SigilStamp({ temple = 'undead', sigil, params, onActivate }: SigilStampProps) {
    const battleTheme = useBattleSheet();
    return <div className={styles.stamp}>
        <Sprite className={styles.stampFrame} sheet={battleTheme} name={`stamp_${temple}`} />
        <div className={styles.stampGlyph}>
            <SigilIcon sigil={sigil} params={params} scale={0.9} onActivate={onActivate} />
        </div>
    </div>;
}
