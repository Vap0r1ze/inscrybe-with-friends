import styles from './Rulebook.module.css';
import { openInRulebook, useEntryData, useRulebook, useShownRuleset } from '@/hooks/useRulebook';
import { Entry, EntrySegment, IndexTab, getEntryTagDisplay, parseEntryTag } from '@/lib/rulebook';
import { Text } from './ui/Text';
import classNames from 'classnames';
import { Button } from './inputs/Button';
import { Select } from './inputs/Select';
import { SigilButton } from './inputs/SigilButton';
import { Sprite } from './sprites/Sprite';
import { Spritesheets } from '@/lib/spritesheets';
import { CardSprite } from './sprites/CardSprite';
import { SigilSprite } from './sprites/SigilSprite';
import { RulebookIndex } from './RulebookIndex';
import { RULESET_IDS, RulesetId, isRulesetId, rulesets } from '@/lib/defs/prints';
import { isSigil } from '@/lib/defs/sigils';
import { getSigilParams } from '@/lib/engine/Card';
import { useBattleSheet } from '@/hooks/useBattleTheme';
import { memo, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';

const RULESET_OPTIONS = RULESET_IDS.map((id): [string, string] => [id, rulesets[id].name]);

export function Rulebook() {
    const entry = useRulebook(state => state.entry);
    const ruleset = useShownRuleset();
    const canGoBack = useRulebook(state => state.history.length > 0);
    const entryData = useEntryData();
    const isOpen = !!entry;

    // Escape closes only the rulebook: capture runs before the listeners of a modal under it
    useEffect(() => {
        if (!isOpen) return;
        function onKeyDown(event: KeyboardEvent) {
            if (event.key !== 'Escape') return;
            event.stopImmediatePropagation();
            const { entry, search, setSearch, close } = useRulebook.getState();
            if (entry?.type === 'index' && entry.id === 'cards' && search) setSearch('');
            else close();
        }
        window.addEventListener('keydown', onKeyDown, { capture: true });
        return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
    }, [isOpen]);

    return <AnimatePresence>
        {entry && <motion.div
            key="rulebook"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.1 }}
            className={styles.backdrop}
            onClick={useRulebook.getState().close}
        >
            <div className={classNames(styles.rulebook, {
                [styles.missing]: !entryData,
            })} onClick={event => event.stopPropagation()}>
                {entryData ? <>
                    <EntryDisplay entry={entry} ruleset={ruleset} />
                    <div className={classNames(styles.title, entry.type === 'index' && styles.indexTitle)}>
                        <Text size={12}>{entryData.title}</Text>
                        {entry.type === 'tribe' && <Text className={styles.kind}>(Tribe)</Text>}
                        {entry.type === 'index' && <Select
                            className={styles.ruleset}
                            options={RULESET_OPTIONS}
                            value={ruleset}
                            onSelect={id => isRulesetId(id) && useRulebook.getState().pickRuleset(id)}
                        />}
                    </div>
                    <div className={styles.nav}>
                        {canGoBack && <Button className={styles.navButton} title="Back" onClick={useRulebook.getState().back}>
                            <Sprite sheet={Spritesheets.icons} name="back" />
                        </Button>}
                        {entry.type !== 'index' && <Button className={styles.navButton} title="All pages" onClick={() => openInRulebook(`index:${indexTabOf(entry)}`)}>
                            <Sprite sheet={Spritesheets.icons} name="list" />
                        </Button>}
                        <Button className={styles.navButton} title="Close" onClick={useRulebook.getState().close}>
                            <Sprite sheet={Spritesheets.icons} name="close" />
                        </Button>
                    </div>
                    {entry.type === 'index' ? <RulebookIndex tab={entry.id as IndexTab} ruleset={ruleset} /> : <div className={styles.description}>
                        <Text className={styles.body}>
                            {entryData.description.map((segment, i, segments) => (
                                // A quote already ends its line
                                segment.type === 'break' && segments[i - 1]?.type === 'quote'
                                    ? null
                                    : <EntrySeg key={i} ruleset={ruleset} segment={segment} />
                            ))}
                        </Text>
                    </div>}
                </> : (
                    <Text>Missing Entry ({ entry.id })</Text>
                )}
            </div>
        </motion.div>}
    </AnimatePresence>;
}

/** The tab of the list that a page is in. */
function indexTabOf(entry: Entry): IndexTab {
    if (entry.type === 'sigil') return 'sigils';
    if (entry.type === 'print') return 'cards';
    return 'rules';
}

function EntrySeg({ segment, ruleset }: { ruleset: RulesetId, segment: EntrySegment }) {
    if (segment.type === 'text') return <>{segment.text}</>;
    if (segment.type === 'link') return (
        <span className={styles.link} onClick={() => openInRulebook(segment.tag)}>{getEntryTagDisplay(ruleset, segment.tag)}</span>
    );
    if (segment.type === 'value') return <span className={styles.value}>{segment.text}</span>;
    if (segment.type === 'break') return <br />;
    if (segment.type === 'quote') return (
        <span className={styles.quote}>
            {segment.content.map((inner, i) => <EntrySeg key={i} ruleset={ruleset} segment={inner} />)}
        </span>
    );
    return null;
}

/** Sprites from the board for the pages about resources. */
const RESOURCE_ICONS: Partial<Record<string, string[]>> = {
    blood: ['blood'],
    bones: ['bones'],
    energy: ['energy'],
    mox: ['moxG', 'moxO', 'moxB'],
};

const EntryDisplay = memo(function EntryDisplay({ ruleset, entry }: { ruleset: RulesetId, entry: Entry }) {
    const display = useEntryIcon(entry, ruleset);
    return display ? <div className={styles.display}>{display}</div> : null;
});

/** A page's picture on its own, for the list of pages. */
export const EntryIcon = memo(function EntryIcon({ ruleset, tag }: { ruleset: RulesetId, tag: string }) {
    return useEntryIcon(parseEntryTag(tag), ruleset);
});

function useEntryIcon(entry: Entry | null, ruleset: RulesetId) {
    const battleSheet = useBattleSheet();
    if (!entry) return null;
    if (entry.type === 'sigil') {
        const sigil = entry.id;
        return sigil.startsWith('activated')
            ? <SigilButton sigil={sigil} params={isSigil(sigil) ? getSigilParams(rulesets[ruleset], entry.card, sigil) : undefined} />
            : <SigilSprite sigil={sigil} />;
    }
    if (entry.type === 'print') {
        const print = rulesets[ruleset].prints[entry.id];
        if (!print) return null;
        return <CardSprite print={print} ruleset={ruleset} />;
    }
    if (entry.type === 'stat') return <Sprite sheet={Spritesheets.statIcons} name={entry.id} />;
    const icons = entry.type === 'base' && RESOURCE_ICONS[entry.id];
    if (icons) return <div className={styles.icons}>
        {icons.map(name => <Sprite key={name} sheet={battleSheet} name={name} />)}
    </div>;
    return null;
}
