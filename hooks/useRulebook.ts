import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { RULESET_IDS, RulesetId } from '@/lib/defs/prints';
import { Entry, EntryData, IndexTab, getEntryData, parseEntryTag, pickArticles } from '@/lib/rulebook';
import { triggerSound } from './useAudio';

interface RulebookStore {
    entry: Entry | null;
    /** Pages opened before this one since the rulebook was opened, newest last. */
    history: Entry[];
    /** How far down each tab of the list was scrolled. */
    indexScroll: Partial<Record<IndexTab | 'search', number>>;
    search: string;
    openTemples: Record<string, boolean>;
    currentRuleset: RulesetId;
    pickedRuleset: RulesetId | null;
    pickRuleset(ruleset: RulesetId): void;
    setSearch(search: string): void;
    open(entry: Entry): void;
    showTab(tab: IndexTab): void;
    back(): void;
    close(): void;
}

export const useRulebook = create<RulebookStore>(
    (set, get) => ({
        entry: null,
        history: [],
        indexScroll: {},
        search: '',
        openTemples: {},
        currentRuleset: RULESET_IDS[0],
        pickedRuleset: null,
        pickRuleset: (ruleset) => set(({ history }) => ({
            pickedRuleset: ruleset,
            history: history.filter(entry => getEntryData(entry, ruleset)),
        })),
        setSearch: (search) => set(({ indexScroll }) => ({ search, indexScroll: { ...indexScroll, search: 0 } })),
        open: (entry) => set(({ entry: current, history }) => {
            if (!current) return { entry };
            if (current.type === entry.type && current.id === entry.id && current.card === entry.card) return {};
            return { entry, history: [...history, current], ...entry.type === 'index' && { search: '' } };
        }),
        showTab: (tab) => set({ entry: { type: 'index', id: tab } }),
        back: () => {
            const { history } = get();
            if (!history.length) return;
            triggerSound('rulebookFlip');
            set({ entry: history.at(-1), history: history.slice(0, -1) });
        },
        close: () => set({ entry: null, history: [], indexScroll: {}, search: '', openTemples: {}, pickedRuleset: null }),
    }),
);

/** Makes the rulebook show this ruleset's cards for as long as the component is mounted. */
export function useRulebookRuleset(ruleset: RulesetId | null) {
    useEffect(() => {
        useRulebook.setState({ currentRuleset: ruleset ?? RULESET_IDS[0] });
        return () => useRulebook.setState({ currentRuleset: RULESET_IDS[0] });
    }, [ruleset]);
}

export function useShownRuleset() {
    return useRulebook(state => state.pickedRuleset ?? state.currentRuleset);
}

export function openInRulebook(entryTag: string) {
    console.debug(`Looking up [${entryTag}]`);
    const entry = parseEntryTag(entryTag);
    if (!entry) return;

    const rulebookStore = useRulebook.getState();
    if (!rulebookStore.entry) triggerSound('rulebookOpen');
    else triggerSound('rulebookFlip');

    rulebookStore.open(entry);
}

export function useEntryData(): EntryData | null {
    const entry = useRulebook(state => state.entry);
    const ruleset = useShownRuleset();
    return useMemo(() => {
        const entryData = getEntryData(entry, ruleset);
        if (!entryData) return null;
        pickArticles(entryData.description, ruleset);
        return entryData;
    }, [entry, ruleset]);
}
