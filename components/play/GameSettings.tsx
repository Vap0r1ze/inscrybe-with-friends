import styles from './GameSettings.module.css';
import classNames from 'classnames';
import { useState } from 'react';
import { Button } from '@/components/inputs/Button';
import { Modal } from '@/components/ui/Modal';
import { Text } from '@/components/ui/Text';
import { triggerSound } from '@/hooks/useAudio';
import { useGameSettings } from '@/hooks/useGameSettings';
import { DEFAULT_GAME_SETTINGS, GameSettings, describeChanges } from '@/lib/gameSettings';

/** Shows the settings the next game will use, and opens the menu to change them. */
export function GameSettingsButton() {
    const [open, setOpen] = useState(false);
    const { settings, change } = useGameSettings();
    const changes = describeChanges(settings);

    return <>
        <Button className={styles.open} onClick={() => setOpen(true)}>
            <Text>Game Settings</Text>
            <Text className={classNames(styles.summary, { [styles.changed]: changes.length })}>{changes.length > 1 ? `${changes.length} changes` : changes[0] ?? 'Default'}</Text>
        </Button>
        {open && <Modal title="Game Settings" wide onClose={() => setOpen(false)}>
            <Setting name="lives" label="Lives" options={[[1, '1'], [2, '2'], [3, '3']]} />
            <Setting name="startingHand" label="Opening hand" hint="Plus one, from your side deck if you have one" options={[[3, '3'], [4, '4'], [5, '5']]} />
            <Setting name="hammersPerTurn" label="Hammers per turn" options={[[0, 'None'], [1, '1'], [-1, 'No limit']]} />
            <Setting name="starvation" label="Starvation" hint="Punishes running out of cards" options={[[true, 'On'], [false, 'Off']]} />
            <Setting name="fairHand" label="Fair hands" hint="Start with a playable card" options={[[true, 'On'], [false, 'Off']]} />
            <Setting name="deckRestrictions" label="Deck restrictions" hint="Size, rares and banned cards" options={[[true, 'On'], [false, 'Off']]} />
            <div className={styles.actions}>
                <Button className={styles.action} disabled={!changes.length} onClick={() => change(DEFAULT_GAME_SETTINGS)}><Text size={12}>Reset</Text></Button>
                <Button className={classNames(styles.action, styles.picked)} onClick={() => setOpen(false)}><Text size={12}>Done</Text></Button>
            </div>
        </Modal>}
    </>;
}

/** The settings that aren't on their default, so nobody accepts a game without knowing them. */
export function ChangedSettings({ settings }: { settings: GameSettings }) {
    const changes = describeChanges(settings);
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
}
function Setting<K extends keyof GameSettings>({ name, label, hint, options }: SettingProps<K>) {
    const { settings, change } = useGameSettings();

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
