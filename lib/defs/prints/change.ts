import { CardPrint, Ruleset } from '../../engine/Card';

type CardChanges = { [Field in keyof CardPrint]?: CardPrint[Field] | (undefined extends CardPrint[Field] ? null : never) };
type NoExtraFields<Card> = { [Field in Exclude<keyof Card, keyof CardPrint>]: never };
type PrintChanges<Base, Changes> = {
    [Id in keyof Changes]: Id extends keyof Base
        ? Changes[Id] extends null ? null : CardChanges & NoExtraFields<Changes[Id]>
        : CardPrint & NoExtraFields<Changes[Id]>;
};
type ChangedPrints<Base, Changes> = {
    [Id in keyof Base | keyof Changes as Id extends keyof Changes ? Changes[Id] extends null ? never : Id : Id]: CardPrint;
};
type RulesetChanges<Base extends Ruleset<true>, Prints> =
    & Pick<Ruleset<true>, 'name'>
    & Partial<Pick<Ruleset<true>, 'sideDecks' | 'deckRules' | 'theme' | 'settings' | 'traitParams'>>
    & { prints: Prints & PrintChanges<Base['prints'], Prints>; sigilParams?: Partial<Ruleset<true>['sigilParams']> };

function changePrints(base: Record<string, CardPrint>, changes: Record<string, CardChanges | null>): Record<string, CardPrint> {
    const ids = Object.keys(base);
    let last = ids.length - 1;
    for (const id of Object.keys(changes)) {
        if (!Object.hasOwn(base, id)) ids.splice(last + 1, 0, id);
        last = ids.indexOf(id);
    }
    return Object.fromEntries(ids.filter(id => changes[id] !== null).map(id => {
        const fields = Object.entries({ ...base[id], banned: null, ...changes[id] });
        return [id, Object.fromEntries(fields.filter(([, value]) => value != null)) as unknown as CardPrint];
    }));
}

export function changeRuleset<Base extends Ruleset<true>, const Prints>(base: Base, changes: RulesetChanges<Base, Prints>) {
    return {
        ...base,
        ...changes,
        prints: changePrints(base.prints, changes.prints as Record<string, CardChanges | null>) as ChangedPrints<Base['prints'], Prints>,
        sigilParams: { ...base.sigilParams, ...changes.sigilParams },
        traitParams: { ...base.traitParams, ...changes.traitParams },
    };
}
