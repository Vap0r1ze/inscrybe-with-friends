import { CardPrint } from './engine/Card';
import { sigilInfos } from './defs/sigils';

export function matchesSearch({ name, sigils = [] }: CardPrint, search: string) {
    const texts = [name, ...sigils.map(sigil => sigilInfos[sigil].name)].map(text => text.toLowerCase());
    return search.toLowerCase().split(/\s+/).every(word => texts.some(text => text.includes(word)));
}
