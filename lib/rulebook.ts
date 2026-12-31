import { RulesetId, rulesets } from './defs/prints';
import { RulebookPage, basePages, statPages, tribePages } from './defs/rulebook';
import { Sigil, isSigil, sigilInfos } from './defs/sigils';
import { CardPrint, getSigilParams } from './engine/Card';
import { entries, join } from './utils';

export type Entry = {
    type: typeof ENTRY_TYPES[number];
    id: string;
    /** For sigils: the card whose own params the text shows. */
    card?: string;
};
export type EntryMatch = {
    type: string;
    id: string;
    card?: string;
    text?: string;
};
export type EntrySegment = {
    type: 'text',
    text: string,
} | {
    type: 'link',
    tag: string,
} | {
    type: 'value',
    text: string,
} | {
    type: 'break'
} | {
    /** Another entry's text, shown as a blockquote on its own lines. */
    type: 'quote',
    content: EntrySegment[],
};
export type EntryData = {
    title: string;
    description: EntrySegment[];
};
const ENTRY_TYPES = ['base', 'sigil', 'print', 'tribe', 'stat', 'index'] as const;
/** Tabs of the list of every page, opened as `index:rules`. */
export const INDEX_TABS = ['rules', 'sigils', 'cards'] as const;
export type IndexTab = typeof INDEX_TABS[number];
const ENTRY_PATTERN = /(?:(?<type>\w+):)?(?<id>\w+)(?:@(?<card>\w+))?(?:\|(?<text>[\w ]+))?/;
const PAGES: Partial<Record<Entry['type'], Partial<Record<string, RulebookPage>>>> = {
    base: basePages,
    tribe: tribePages,
    stat: statPages,
};

/** The tag for a card's sigil. It names the card too if the card has its own params for the sigil. */
export function getSigilTag(sigil: string, printId: string, print: CardPrint) {
    return Object.hasOwn(print.sigilParams ?? {}, sigil) ? `sigil:${sigil}@${printId}` : `sigil:${sigil}`;
}

export function matchEntryTag(entryTag: string): EntryMatch | null {
    const match = entryTag.match(ENTRY_PATTERN)?.groups as EntryMatch | null;
    if (match && !match.type) match.type = 'base';
    return match;
}
export function parseEntryTag(entryTag: string): Entry | null {
    const match = matchEntryTag(entryTag);
    if (!match) {
        console.log('Could not parse entry tag: %o', entryTag);
        return null;
    }
    if (!ENTRY_TYPES.includes(match.type as never)) {
        console.log('Invalid entry type: %o', match.type);
        return null;
    }
    const entry: Entry = {
        type: match.type as Entry['type'],
        id: match.id,
        card: match.card,
    };
    if (!isEntryValid(entry)) {
        console.log('Invalid entry: %o', entry);
        return null;
    }
    return entry;
}

/** Turns "a(n)" before a link into "a" or "an", to fit the linked name. */
export function pickArticles(segments: EntrySegment[], ruleset: RulesetId) {
    segments.forEach((segment, i) => {
        if (segment.type === 'quote') pickArticles(segment.content, ruleset);
        const next = segments[i + 1];
        if (segment.type !== 'text' || next?.type !== 'link' || !segment.text.endsWith('(n) ')) return;
        const article = 'aeiou'.includes(getEntryTagDisplay(ruleset, next.tag)[0].toLowerCase()) ? 'n ' : ' ';
        segment.text = segment.text.slice(0, -4) + article;
    });
}

function getPage({ type, id }: Entry): RulebookPage | null {
    const pages = PAGES[type];
    return pages && Object.hasOwn(pages, id) ? pages[id]! : null;
}

/** Splits text into plain segments and `[tag|text]` links. */
function parseText(text: string): EntrySegment[] {
    return text.split(/(\[.+?\])/).filter(s => s).map((frag): EntrySegment => (
        frag.startsWith('[') ? { type: 'link', tag: frag.slice(1, -1) } : { type: 'text', text: frag }
    ));
}

function describeSigil(sigil: Sigil, ruleset: RulesetId, card?: string): EntrySegment[] {
    const { description, params } = sigilInfos[sigil];
    return description.split(/(\{.+?\})/).filter(s => s).flatMap((frag): EntrySegment[] => {
        format: if (frag.startsWith('{')) {
            const [idx, whenLimited = ''] = frag.slice(1, -1).split('|');
            const paramIdx = +idx;
            const paramType = params?.[paramIdx];
            if (!paramType) break format;
            const paramValues = getSigilParams(rulesets[ruleset], card, sigil);
            if (!paramValues) break format;
            if (paramType === 'limit') {
                const limit = paramValues[paramIdx];
                return limit == null ? [] : [{ type: 'text', text: whenLimited.replace('#', `${limit}`) }];
            }
            if (paramType === 'number') return [{ type: 'value', text: `${paramValues[paramIdx]}` }];
            if (paramType === 'print') return [{ type: 'link', tag: `print:${paramValues[paramIdx]}` }];
        }
        return parseText(frag);
    });
}

function describePrint(id: string, print: CardPrint, ruleset: RulesetId): EntrySegment[] {
    const segmentParts: EntrySegment[][] = [];

    if (print.desc) segmentParts.push([{ type: 'text', text: print.desc }]);
    if (print.noSac) segmentParts.push([{ type: 'text', text: 'This card cannot be sacrificed.' }]);

    /** The page's title as a link, with its text quoted under it. */
    const pushPage = (tag: string, page: RulebookPage, title = page.title) => segmentParts.push([
        { type: 'link', tag: `${tag}|${title}` },
        { type: 'quote', content: parseText(page.description) },
    ]);
    const pushSigils = (ids: readonly string[] = []) => {
        for (const sigil of ids) {
            const tag = getSigilTag(sigil, id, print);
            const sigilData = getEntryData(parseEntryTag(tag), ruleset);
            if (!sigilData) continue;
            segmentParts.push([
                { type: 'link', tag },
                { type: 'quote', content: sigilData.description },
            ]);
        }
    };

    pushSigils(print.sigils);

    const evolutionLabel = print.sigils?.map(sigil => sigilInfos[sigil].evolutionLabel).find(label => label);
    if (print.evolution && evolutionLabel) {
        segmentParts.push([
            { type: 'text', text: `${evolutionLabel} ` },
            { type: 'link', tag: `print:${print.evolution}` },
        ]);
    }

    pushSigils(print.tribes);

    if (typeof print.power !== 'number') pushPage(`stat:${print.power}`, statPages[print.power]);
    if (print.conduit) pushPage('circuit', basePages.circuit, 'Conduit');

    return join<EntrySegment>(segmentParts, { type: 'break' });
}

function describePage(entry: Entry, page: RulebookPage, ruleset: RulesetId): EntrySegment[] {
    const description = parseText(page.description);
    if (entry.type === 'tribe') {
        const members = entries(rulesets[ruleset].prints).filter(([, print]) => print.tribes?.some(tribe => tribe === entry.id));
        members.forEach(([id], i) => description.push(
            i ? { type: 'text', text: ', ' } : { type: 'break' },
            { type: 'link', tag: `print:${id}` },
        ));
    }
    return description;
}

export function getEntryData(entry: Entry | null, ruleset: RulesetId): EntryData | null {
    if (!entry) return null;
    const { type, id, card } = entry;
    if (type === 'index') return { title: 'Rulebook', description: [] };
    if (type === 'sigil') {
        if (!isSigil(id)) return console.warn('Missing sigil entry: %o', id), null;
        return { title: sigilInfos[id].name, description: describeSigil(id, ruleset, card) };
    }
    if (type === 'print') {
        const print = rulesets[ruleset].prints[id];
        return print ? { title: print.name, description: describePrint(id, print, ruleset) } : null;
    }
    const page = getPage(entry);
    return page && { title: page.title, description: describePage(entry, page, ruleset) };
}

export function isEntryValid(entry: Entry) {
    if (entry.type === 'sigil') return isSigil(entry.id);
    if (entry.type === 'print') return Object.values(rulesets).some(({ prints }) => !!prints[entry.id]);
    if (entry.type === 'index') return INDEX_TABS.includes(entry.id as IndexTab);
    return !!getPage(entry);
}

export function getEntryTagDisplay(ruleset: RulesetId, entryTag: string) {
    const match = matchEntryTag(entryTag);
    const entry = parseEntryTag(entryTag);
    if (!entry) return '(Missing Entry)';
    let text = entry.id;
    if (entry.type === 'sigil' && isSigil(entry.id)) text = sigilInfos[entry.id].name;
    if (entry.type === 'print') text = rulesets[ruleset].prints[entry.id]?.name;
    if (match?.text) text = match.text;
    return text;
}
