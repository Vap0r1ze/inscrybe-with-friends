import styles from './bots.module.css';
import classNames from 'classnames';
import { Fragment, useRef, useState } from 'react';
import { xor } from 'lodash';
import { Button } from '@/components/inputs/Button';
import { rangeSheet } from '@/components/inputs/Range';
import { Select } from '@/components/inputs/Select';
import { Sprite } from '@/components/sprites/Sprite';
import { Avatar } from '@/components/ui/Avatar';
import { Box } from '@/components/ui/Box';
import { Modal } from '@/components/ui/Modal';
import { Text } from '@/components/ui/Text';
import { readAvatar } from '@/lib/avatars';
import { DECK_THEMES, DeckTheme } from '@/lib/bot/decks';
import { BOT_LEVELS, BotLevel, getLevel, getLevelName } from '@/lib/bot/levels';
import { getMixName, parseMixPlan, planRedraft } from '@/lib/bot/mixes';
import type { BotSettings } from '@/lib/bot/search';
import { RULESET_IDS, RulesetId, isRulesetId, rulesets } from '@/lib/defs/prints';
import { Spritesheets } from '@/lib/spritesheets';
import { RouterOutputs, trpc } from '@/lib/trpc';
import { entries, upperFirst } from '@/lib/utils';

type Bot = RouterOutputs['adminBots']['list'][number];
type Draft = Pick<Bot, 'name' | 'enabled' | 'settings'> & {
    id?: string;
    image?: string;
    /** A newly picked avatar that isn't saved yet. */
    avatar?: string;
};

const NEW_BOT: Draft = { name: '', enabled: false, settings: BOT_LEVELS.normal };
const RULESETS = RULESET_IDS.map((id): [string, string] => [id, rulesets[id].name]);

export default function Bots() {
    const bots = trpc.adminBots.list.useQuery(void 0, { refetchOnWindowFocus: false, retry: false });
    // What's being edited: a saved bot by id, or a new one
    const [selected, setSelected] = useState<string | 'new' | null>(null);
    const [isRedrafting, setIsRedrafting] = useState(false);
    const current = bots.data?.find(bot => bot.id === selected) ?? (selected === 'new' ? null : bots.data?.[0]);

    if (bots.error) return <div className={styles.page}>
        <Box className={styles.panel}><Text>{bots.error.message}</Text></Box>
    </div>;
    if (!bots.data) return <div className={styles.page}>
        <Box className={styles.panel}><Text>Loading...</Text></Box>
    </div>;

    return <div className={styles.page}>
        <Box className={classNames(styles.panel, styles.list)}>
            <Text size={16}>Bots</Text>
            {bots.data.map(bot => (
                <Button key={bot.id} className={classNames(styles.bot, { [styles.picked]: bot.id === current?.id })} onClick={() => setSelected(bot.id)}>
                    <Avatar name={bot.name} src={bot.image} size={18} />
                    <span className={styles.botText}>
                        <Text fit>{bot.name}</Text>
                        <Text size={8}>{getLevelName(bot.settings)}, {bot.enabled ? 'on' : 'off'}</Text>
                    </span>
                </Button>
            ))}
            <Button className={styles.button} onClick={() => setSelected('new')}><Text>Add Bot</Text></Button>
            <Button className={styles.button} onClick={() => setIsRedrafting(true)}><Text>Redraft All</Text></Button>
        </Box>
        <BotEditor
            key={current?.id ?? 'new'}
            bot={current ?? null}
            onSaved={async id => {
                await bots.refetch();
                setSelected(id);
            }}
            onDecksChanged={() => bots.refetch()}
        />
        {isRedrafting && <RedraftAllModal bots={bots.data} onRedrafted={() => bots.refetch()} onClose={() => setIsRedrafting(false)} />}
    </div>;
}

function RedraftAllModal({ bots, onRedrafted, onClose }: {
    bots: Bot[];
    onRedrafted: () => Promise<unknown>;
    onClose: () => void;
}) {
    const [code, setCode] = useState('');
    const redraft = trpc.adminBots.redraftAll.useMutation({
        onSuccess: async () => {
            await onRedrafted();
            onClose();
        },
    });
    const plan = parseMixPlan(code);
    const changes = plan && entries(plan).map(([ruleset, levels]) => ({
        ruleset,
        bots: bots.map(({ id, name, settings, decks }) => {
            const level = getLevel(settings);
            return { id, name, level, mixes: level && levels[level], removed: level ? planRedraft(decks, ruleset, levels[level]).removed : [] };
        }),
    }));
    const canRedraft = !!changes?.some(({ bots }) => bots.some(({ level }) => level));

    return <Modal title="Redraft all decks" wide locked={redraft.isPending} onClose={onClose}>
        <Text>Paste the code from pnpm bots:mixes</Text>
        <input className={styles.code} aria-label="Redraft code" autoFocus spellCheck={false} value={code} onChange={event => setCode(event.target.value)} />
        {!!code.trim() && !plan && <Text className={styles.error}>This isn&apos;t a redraft code</Text>}
        {changes && <div className={styles.changes}>{changes.map(({ ruleset, bots }) => <Fragment key={ruleset}>
            <Text size={12}>{rulesets[ruleset].name}</Text>
            {bots.map(({ id, name, level, mixes, removed }) => <div key={id} className={styles.change}>
                <Text>{name} ({upperFirst(level ?? 'custom')})</Text>
                <span className={styles.changeDecks}>
                    {mixes
                        ? <Text>{mixes.map(getMixName).join(', ')}</Text>
                        : <Text className={styles.muted}>Skipped, since its settings don&apos;t match a level</Text>}
                    {!!removed.length && <Text className={styles.error}>Deletes {removed.map(deck => deck.name).join(', ')}</Text>}
                </span>
            </div>)}
        </Fragment>)}</div>}
        {redraft.error && <Text className={styles.error}>{redraft.error.message}</Text>}
        <div className={styles.group}>
            <Button className={styles.modalButton} onClick={onClose} disabled={redraft.isPending}><Text size={12}>Cancel</Text></Button>
            <Button className={classNames(styles.modalButton, styles.dark)} border="--ui" onClick={() => redraft.mutate({ code })} disabled={!canRedraft || redraft.isPending}>
                <Text size={12}>Redraft</Text>
            </Button>
        </div>
    </Modal>;
}

function BotEditor({ bot, onSaved, onDecksChanged }: {
    bot: Bot | null;
    onSaved: (id: string) => void;
    onDecksChanged: () => void;
}) {
    const saved: Draft = bot ?? NEW_BOT;
    const [draft, setDraft] = useState(saved);
    // Which ruleset's decks are shown, and drafted
    const [ruleset, setRuleset] = useState<RulesetId>(RULESET_IDS[0]);
    const [themes, setThemes] = useState<DeckTheme[]>([]);
    const change = (changes: Partial<Draft>) => setDraft(draft => ({ ...draft, ...changes }));
    const setting = <K extends keyof BotSettings>(key: K) => (value: BotSettings[K]) => change({ settings: { ...draft.settings, [key]: value } });

    const save = trpc.adminBots.save.useMutation({
        onSuccess: ({ id }, { avatar }) => {
            change({ avatar: undefined });
            // The browser would keep showing the old picture on other pages for a while
            if (avatar) fetch(`/api/avatar/${id}`, { cache: 'reload' }).catch(() => {});
            onSaved(id);
        },
    });
    const draftDeck = trpc.adminBots.draftDeck.useMutation({ onSuccess: onDecksChanged });
    const deleteDeck = trpc.adminBots.deleteDeck.useMutation({ onSuccess: onDecksChanged });
    const error = save.error ?? draftDeck.error ?? deleteDeck.error;

    const { name, enabled, settings, avatar } = draft;
    const isDirty = !bot || !!avatar || (['name', 'enabled', 'settings'] as const)
        .some(key => JSON.stringify(draft[key]) !== JSON.stringify(saved[key]));
    const level = getLevelName(settings);
    const levels = Object.keys(BOT_LEVELS).map((id): [string, string] => [id, upperFirst(id)]);

    const decks = bot?.decks.filter(deck => deck.ruleset === ruleset) ?? [];

    return <Box className={classNames(styles.panel, styles.editor)}>
        <div className={styles.row}>
            <Text size={16}>{bot ? bot.name : 'New Bot'}</Text>
            <Button className={classNames(styles.button, styles.dark)} onClick={() => save.mutate({ id: bot?.id, name, enabled, settings, avatar })} disabled={!isDirty || !name.trim() || save.isPending}>
                <Text>{bot && !isDirty ? 'Saved' : 'Save'}</Text>
            </Button>
        </div>
        <label className={styles.row}>
            <Text>Name</Text>
            <input className={styles.name} value={name} maxLength={32} onChange={event => change({ name: event.target.value })} />
        </label>
        <AvatarPicker name={name} image={avatar ?? saved.image} onPick={avatar => change({ avatar })} />
        <div className={styles.row}>
            <Text>Can be played against</Text>
            <Button className={classNames(styles.button, { [styles.dark]: enabled })} onClick={() => change({ enabled: !enabled })}>
                <Text>{enabled ? 'On' : 'Off'}</Text>
            </Button>
        </div>
        <div className={styles.row}>
            <Text>Level</Text>
            <Select options={levels} value={level.toLowerCase()} content={level} onSelect={id => change({ settings: BOT_LEVELS[id as BotLevel] })} />
        </div>
        <Stepper label="Moves it plans ahead" value={settings.depth} min={1} max={10} onChange={setting('depth')} />
        <Stepper label="Lines it compares" value={settings.width} min={1} max={12} onChange={setting('width')} />
        <Stepper label="Guesses at hidden cards" value={settings.guesses} min={1} max={6} onChange={setting('guesses')} />
        <Stepper label="Mistakes" value={settings.temperature} min={0} max={5} step={0.25} onChange={setting('temperature')} />
        <div className={styles.row}>
            <Text>Thinks about your reply</Text>
            <Button className={classNames(styles.button, { [styles.dark]: settings.reply })} onClick={() => setting('reply')(!settings.reply)}>
                <Text>{settings.reply ? 'On' : 'Off'}</Text>
            </Button>
        </div>

        <div className={styles.row}>
            <Text size={12}>Decks</Text>
            {bot && <Select options={RULESETS} value={ruleset} onSelect={id => isRulesetId(id) && setRuleset(id)} />}
        </div>
        {!bot && <Text className={styles.muted}>Save the bot to draft decks for it</Text>}
        {decks.map(deck => <div key={deck.id} className={styles.row}>
            <Text>{deck.name}</Text>
            <span className={styles.group}>
                <CopyCodeButton deckId={deck.id} />
                {!!deck.themes.length && <RedraftButton deckId={deck.id} onRedrafted={onDecksChanged} />}
                <Button className={styles.button} onClick={() => deleteDeck.mutate({ deckId: deck.id })} disabled={deleteDeck.isPending}>
                    <Text>Delete</Text>
                </Button>
            </span>
        </div>)}
        {bot && !decks.length && <Text className={styles.error}>Needs a deck before anyone can play it with {rulesets[ruleset].name} decks</Text>}
        {bot && <><div className={styles.row}>
            <Text>Deck types</Text>
            <span className={styles.group}>
                {DECK_THEMES.map(theme => (
                    <Button
                        key={theme}
                        className={classNames(styles.button, { [styles.dark]: themes.includes(theme) })}
                        onClick={() => setThemes(xor(themes, [theme]))}
                    >
                        <Text>{upperFirst(theme)}</Text>
                    </Button>
                ))}
            </span>
        </div>
        <Button className={styles.button} onClick={() => draftDeck.mutate({ id: bot.id, ruleset, themes })} disabled={!themes.length || draftDeck.isPending}>
            <Text>{themes.length > 1 ? 'Draft Mixed Deck' : 'Draft Deck'}</Text>
        </Button></>}
        {error && <Text className={styles.error}>{error.message}</Text>}
    </Box>;
}

function AvatarPicker({ name, image, onPick }: {
    name: string;
    image?: string;
    onPick: (avatar: string) => void;
}) {
    const input = useRef<HTMLInputElement>(null);
    const [failed, setFailed] = useState(false);

    const onFile = async (file?: File) => {
        if (!file) return;
        try {
            onPick(await readAvatar(file));
            setFailed(false);
        } catch {
            setFailed(true);
        }
    };

    return <>
        <div className={styles.row}>
            <Text>Avatar</Text>
            <span className={styles.group}>
                <Avatar name={name} src={image} size={28} />
                <Button className={styles.button} onClick={() => input.current?.click()}><Text>Upload</Text></Button>
            </span>
            <input
                ref={input}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                aria-label="Avatar"
                hidden
                onChange={event => {
                    onFile(event.target.files?.[0]);
                    // So picking the same file again still counts as a change
                    event.target.value = '';
                }}
            />
        </div>
        {failed && <Text className={styles.error}>Couldn&apos;t read that file as a picture</Text>}
    </>;
}

/** Copies a deck's share code, and shows it in case the browser won't let it. */
function CopyCodeButton({ deckId }: { deckId: string }) {
    const [copied, setCopied] = useState(false);
    const share = trpc.adminBots.shareDeck.useMutation({
        onSuccess: ({ shareCode }) => navigator.clipboard.writeText(shareCode).then(() => setCopied(true)).catch(() => {}),
    });
    const code = share.data?.shareCode;
    return <>
        {code && <Text>{copied ? `Copied ${code}` : code}</Text>}
        {share.error && <Text className={styles.error}>{share.error.message}</Text>}
        <Button className={styles.icon} title="Copy share code" onClick={() => share.mutate({ deckId })} disabled={share.isPending}>
            <Sprite sheet={Spritesheets.icons} name="clipboard" />
        </Button>
    </>;
}

/** Gives a deck new cards of the same types. Its name stays, so the button says when it's done. */
function RedraftButton({ deckId, onRedrafted }: { deckId: string, onRedrafted: () => void }) {
    const redraft = trpc.adminBots.redraftDeck.useMutation({ onSuccess: onRedrafted });
    return <>
        {redraft.error && <Text className={styles.error}>{redraft.error.message}</Text>}
        <Button className={styles.button} onClick={() => redraft.mutate({ deckId })} disabled={redraft.isPending}>
            <Text>{redraft.isSuccess ? 'Redrafted' : 'Redraft'}</Text>
        </Button>
    </>;
}

function Stepper({ label, value, min, max, step = 1, onChange }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    onChange: (value: number) => void;
}) {
    return <div className={styles.row}>
        <Text>{label}</Text>
        <span className={styles.group}>
            <Button className={styles.step} title={`${label}: less`} onClick={() => onChange(Math.max(min, value - step))} disabled={value <= min}><Sprite className={styles.stepIcon} sheet={rangeSheet} name="decr" /></Button>
            <span className={styles.value}><Text size={16}>{value}</Text></span>
            <Button className={styles.step} title={`${label}: more`} onClick={() => onChange(Math.min(max, value + step))} disabled={value >= max}><Sprite className={styles.stepIcon} sheet={rangeSheet} name="incr" /></Button>
        </span>
    </div>;
}
