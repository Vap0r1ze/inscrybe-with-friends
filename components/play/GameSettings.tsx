import styles from './GameSettings.module.css';
import classNames from 'classnames';
import { useState } from 'react';
import { Button } from '@/components/inputs/Button';
import { Modal } from '@/components/ui/Modal';
import { Text } from '@/components/ui/Text';
import { triggerSound } from '@/hooks/useAudio';
import { useGameSettings } from '@/hooks/useGameSettings';
import { GameSettings, describeChanges } from '@/lib/gameSettings';
import { isRulesetId } from '@/lib/defs/prints';

/** Shows the settings the next game will use, and opens the menu to change them. */
export function GameSettingsButton({ ruleset: pickedRuleset }: { ruleset?: string }) {
    const [open, setOpen] = useState(false);
    const { ruleset, settings, change, reset } = useGameSettings(pickedRuleset);
    const changes = describeChanges(settings, ruleset);
    const shared = { settings, change };

    return <>
        <Button className={styles.open} onClick={() => setOpen(true)}>
            <Text>Game Settings</Text>
            <Text className={classNames(styles.summary, { [styles.changed]: changes.length })}>{changes.length > 1 ? `${changes.length} changes` : changes[0] ?? 'Default'}</Text>
        </Button>
        {open && <Modal title="Game Settings" wide onClose={() => setOpen(false)}>
            <Setting {...shared} name="lives" label="Lives" options={[[1, '1'], [2, '2'], [3, '3']]} />
            <Setting {...shared} name="startingHand" label="Opening hand" hint="Plus one, from your side deck if you have one" options={[[3, '3'], [4, '4'], [5, '5']]} />
            <Setting {...shared} name="hammersPerTurn" label="Hammers per turn" options={[[0, 'None'], [1, '1'], [-1, 'No limit']]} />
            <Setting {...shared} name="starvation" label="Starvation" hint="Punishes running out of cards" options={[[true, 'On'], [false, 'Off']]} />
            <Setting {...shared} name="fairHand" label="Fair hands" hint="Start with a playable card" options={[[true, 'On'], [false, 'Off']]} />
            <Setting {...shared} name="deckRestrictions" label="Deck restrictions" hint="Decks must follow their ruleset" options={[[true, 'On'], [false, 'Off']]} />
            <div className={styles.actions}>
                <Button className={styles.action} disabled={!changes.length} onClick={reset}><Text size={12}>Reset</Text></Button>
                <Button className={classNames(styles.action, styles.picked)} onClick={() => setOpen(false)}><Text size={12}>Done</Text></Button>
            </div>
        </Modal>}
    </>;
}

/** The settings that aren't on their default, so nobody accepts a game without knowing them. */
export function ChangedSettings({ settings, ruleset }: { settings: GameSettings, ruleset?: string }) {
    const changes = describeChanges(settings, ruleset && isRulesetId(ruleset) ? ruleset : undefined);
    if (!changes.length) return null;
    return <div className={styles.changes}>
        <Text size={12}>Changed settings</Text>
        {changes.map(change => <Text key={change} className={styles.hint}>{change}</Text>)}
    </div>;
}

interface SettingProps<K extends keyof GameSettings> {
    name: K;
    label: string;
    hint?: string;
    options: [GameSettings[K], string][];
    settings: GameSettings;
    change(changes: Partial<GameSettings>): void;
}
function Setting<K extends keyof GameSettings>({ name, label, hint, options, settings, change }: SettingProps<K>) {
    return <div className={styles.setting}>
        <div className={styles.label}>
            <Text size={12}>{label}</Text>
            {hint && <Text className={styles.hint}>{hint}</Text>}
        </div>
        <div className={styles.options}>
            {options.map(([value, text]) => <Button
                key={text}
                className={classNames(styles.option, { [styles.picked]: settings[name] === value })}
                onClick={() => {
                    change({ [name]: value });
                    triggerSound('select');
                }}
            >
                <Text>{text}</Text>
            </Button>)}
        </div>
    </div>;
}
