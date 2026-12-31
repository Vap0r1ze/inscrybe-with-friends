import styles from './RulebookIndex.module.css';
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import classNames from 'classnames';
import { openInRulebook, useRulebook } from '@/hooks/useRulebook';
import { IndexTab, INDEX_TABS } from '@/lib/rulebook';
import { basePages, statPages, tribePages } from '@/lib/defs/rulebook';
import { RulesetId, rulesets } from '@/lib/defs/prints';
import { sigilInfos } from '@/lib/defs/sigils';
import { entries } from '@/lib/utils';
import { Button } from './inputs/Button';
import { SearchBox } from './inputs/SearchBox';
import { EntryIcon } from './Rulebook';
import { HoverBorder } from './ui/HoverBorder';
import { TempleSections } from './ui/TempleSections';
import { Text } from './ui/Text';

const TAB_LABELS: Record<IndexTab, string> = {
    rules: 'Rules',
    sigils: 'Sigils',
    cards: 'Cards',
};

const openPrint = (id: string) => openInRulebook(`print:${id}`);

/** Every page in the rulebook, by kind. */
export function RulebookIndex({ tab, ruleset }: { tab: IndexTab, ruleset: RulesetId }) {
    const { showTab, setSearch, openTemples } = useRulebook.getState();
    const indexScroll = useRulebook(state => state.indexScroll);
    const searchInput = useRulebook(state => state.search);
    const search = searchInput.trim();
    const list = tab === 'cards' && search ? 'search' : tab;
    const listRef = useRef<HTMLDivElement>(null);

    // Going back to the list returns to the same place in it
    useLayoutEffect(() => {
        if (listRef.current) listRef.current.scrollTop = indexScroll[list] ?? 0;
    }, [indexScroll, list]);
    const onScroll = useCallback(() => {
        if (listRef.current) indexScroll[list] = listRef.current.scrollTop;
    }, [indexScroll, list]);

    return <div className={styles.index}>
        <div className={styles.tabs}>
            {INDEX_TABS.map(id => (
                <Button key={id} className={classNames(styles.tab, id === tab && styles.picked)} onClick={() => showTab(id)}>
                    <Text>{TAB_LABELS[id]}</Text>
                </Button>
            ))}
        </div>
        {tab === 'cards' && <SearchBox className={styles.search} placeholder="Search cards or sigils" value={searchInput} onChange={setSearch} />}
        <div className={styles.list} ref={listRef} onScroll={onScroll}>
            {tab === 'rules' && <Rules ruleset={ruleset} />}
            {tab === 'sigils' && <Sigils ruleset={ruleset} />}
            {tab === 'cards' && <TempleSections key={`${ruleset} ${!!search}`} className={styles.temples} ruleset={ruleset} search={search} remembered={search ? undefined : openTemples} onSelect={openPrint} />}
        </div>
    </div>;
}

const RESOURCES = ['blood', 'bones', 'energy', 'mox'];
const baseLinks = entries(basePages).map(([id, page]): [string, string] => [id, page.title]);

function Rules({ ruleset }: { ruleset: RulesetId }) {
    const usedStats = new Set(Object.values(rulesets[ruleset].prints).map(print => print.power));
    return <>
        <Heading>Basics</Heading>
        <Links pages={baseLinks.filter(([id]) => !RESOURCES.includes(id))} />
        <Heading>Resources</Heading>
        <Links ruleset={ruleset} pages={baseLinks.filter(([id]) => RESOURCES.includes(id))} />
        <Heading>Special power</Heading>
        <Links ruleset={ruleset} pages={entries(statPages).filter(([id]) => usedStats.has(id)).map(([id, page]) => [`stat:${id}`, page.title])} />
        <Heading>Tribes</Heading>
        <Links pages={entries(tribePages).map(([id, page]) => [`tribe:${id}`, page!.title])} />
    </>;
}

function Heading({ children }: { children: string }) {
    return <div className={styles.heading}><Text size={12}>{children}</Text></div>;
}

function Sigils({ ruleset }: { ruleset: RulesetId }) {
    const pages = useMemo(() => {
        const used = new Set(Object.values(rulesets[ruleset].prints).flatMap(print => print.sigils ?? []));
        return [...used]
            .map((id): [string, string] => [`sigil:${id}`, sigilInfos[id].name])
            .sort(([, a], [, b]) => a.localeCompare(b));
    }, [ruleset]);
    return <Links ruleset={ruleset} pages={pages} />;
}

/** Links to pages, with their pictures if given a ruleset. */
function Links({ pages, ruleset }: { pages: [tag: string, title: string][], ruleset?: RulesetId }) {
    return <div className={styles.links}>
        {pages.map(([tag, title]) => (
            <div key={tag} className={classNames(styles.link, !ruleset && styles.plain)} role="button" data-hover-target data-hover-blip onClick={() => openInRulebook(tag)}>
                {ruleset && <div className={styles.icon}><EntryIcon tag={tag} ruleset={ruleset} /></div>}
                <Text>{title}</Text>
                <HoverBorder color="--ui-dark" />
            </div>
        ))}
    </div>;
}
