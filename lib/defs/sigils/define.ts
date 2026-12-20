import { CardPos } from '../../engine/Card';
import { SigilParam, SigilParamType } from '../../engine/constants';
import { EffectTarget, EffectTriggers } from '../../engine/Effects';
import { Buff } from '../buffs';

/** The values a ruleset passes for a sigil's `params`, e.g. `['print']` becomes `[string]`. */
export type SigilParamValues<P extends readonly SigilParamType[]> = {
    -readonly [I in keyof P]: SigilParam<P[I]>;
};

export interface SigilInfo<P extends readonly SigilParamType[] = readonly SigilParamType[]> {
    name: string;
    /** Rulebook text. `{0}`, `{1}`… are replaced with the ruleset's params for this sigil. */
    description: string;
    buffs?: readonly Buff[];
    params?: P;
}

export interface SigilEffects<Params = never> extends EffectTriggers<Params> {
    /** Sigil ids whose effects must run before this one's when both trigger on the same event. */
    runAfter?: readonly string[];
    runAs?: EffectTarget;
    runAt?: CardPos[0];
}

export interface SigilDef<P extends readonly SigilParamType[] = readonly SigilParamType[]>
    extends SigilInfo<P>, SigilEffects<SigilParamValues<P>> {}

/**
 * Declares a sigil: its rulebook info and its effects together. Effect handlers get the
 * sigil's params typed from `params`, so `params: ['print']` gives handlers `[print: string]`.
 */
export function defineSigil<const P extends readonly SigilParamType[] = []>(def: SigilDef<P>): SigilDef<P> {
    return def;
}
