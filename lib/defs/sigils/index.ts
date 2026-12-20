import { CardPos } from '../../engine/Card';
import { SigilParamType } from '../../engine/constants';
import { cardSigils } from './cards';
import { combatSigils } from './combat';
import { deathSigils } from './death';
import { SigilDef, SigilInfo, SigilParamValues } from './define';
import { movementSigils } from './movement';
import { resourceSigils } from './resources';

export { defineSigil } from './define';
export type { SigilDef, SigilEffects, SigilInfo, SigilParamValues } from './define';

const SIGILS = {
    ...combatSigils,
    ...cardSigils,
    ...deathSigils,
    ...movementSigils,
    ...resourceSigils,
};

export type Sigil = keyof typeof SIGILS;
export type SigilPos = [CardPos, Sigil];

type ParamsOf<S extends Sigil> = Exclude<typeof SIGILS[S]['params'], undefined>;

/** For each sigil that takes params, the values a ruleset must provide; `never` for the rest. */
export type SigilParamMap = {
    -readonly [S in Sigil]: ParamsOf<S> extends infer P extends readonly SigilParamType[]
        ? P extends readonly [] ? never : SigilParamValues<P>
        : never;
};

/** Every sigil by id. Handlers are typed loosely here: the engine passes each sigil its own params. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const sigils: Record<Sigil, SigilDef<any>> = SIGILS;
export const sigilInfos: Record<Sigil, SigilInfo> = SIGILS;

export function isSigil(id: string): id is Sigil {
    return Object.hasOwn(SIGILS, id);
}
