import React, { useState } from 'react';
import { backend, type DesktopSettings } from '../backend/client.ts';
import { KEPT_KEY, PROVIDER_KEYS, type KeyOwner } from '../backend/providerKeys.ts';

const KEY_NAMES: Record<KeyOwner, string> = {
    gemini: 'Google Gemini', fal: 'fal.ai', replicate: 'Replicate', runway: 'Runway', elevenlabs: 'ElevenLabs', xai: 'xAI Grok', byteplus: 'BytePlus ModelArk', higgsfield: 'Higgsfield', machgen: 'MachGen',
    ltx: 'LTX', sandai: 'Sand AI', wavespeed: 'WaveSpeedAI', brave: 'Brave Search', unsplash: 'Unsplash', huggingface: 'Hugging Face',
};
const isHere = (owner: KeyOwner) => localStorage.getItem(PROVIDER_KEYS[owner]) === KEPT_KEY;

/** Settings → Startup, in the browser version: preferences, presets and keys of the desktop app (#122). Nothing is read before the user asks. */
const DesktopSettingsImport: React.FC = () => {
    const desktop = backend().desktop;
    const [found, setFound] = useState<DesktopSettings | null>(null);
    const [hasPreferences, setHasPreferences] = useState(true);
    const [keys, setKeys] = useState<KeyOwner[]>([]);
    const [isBusy, setIsBusy] = useState(false);
    const [error, setError] = useState('');
    const [refused, setRefused] = useState<string[]>([]);
    const [isDone, setIsDone] = useState(false);
    const [brought, setBrought] = useState<Record<string, string>>({});
    if (!desktop) return null;

    const during = async (work: () => Promise<void>) => {
        setIsBusy(true);
        setError('');
        try { await work(); } catch (problem) { setError((problem as Error).message); } finally { setIsBusy(false); }
    };
    const look = () => during(async () => {
        const there = await desktop.look();
        setFound(there);
        setHasPreferences(there.preferences.length > 0);
        setKeys(there.keys.filter((owner) => !isHere(owner))); // one that is here is replaced only when it is chosen
    });
    const take = () => during(async () => {
        const taken = await desktop.take({ preferences: hasPreferences, keys });
        setRefused(taken.refused.map(({ provider, reason }) => `${KEY_NAMES[provider]}: ${reason}`));
        setBrought(taken.preferences);
        setIsDone(true);
    });
    /** Written as the page goes: until then the app would write its own over them, as with each save of a project. */
    const reopen = () => during(async () => {
        const before = Object.keys(brought).map((name) => [name, localStorage.getItem(name)] as const);
        try { for (const [name, value] of Object.entries(brought)) localStorage.setItem(name, value); } catch {
            for (const [name] of before) localStorage.removeItem(name);
            for (const [name, value] of before) if (value !== null) localStorage.setItem(name, value);
            throw new Error('This browser has no room for these preferences, so they stay as they were. The keys were brought.');
        }
        window.location.reload();
    });

    return (
        <div className="pk-card" data-automation-id="settings.desktop-import">
            <div className="pk-card__head">
                <span><span className="pk-card__title" style={{ display: 'block' }}>Settings of the desktop app</span><span className="pk-hint">Bring your preferences, presets and API keys from the desktop app on this computer. It keeps its own. Your projects are folders: open them as they are.</span></span>
                {!found && <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={isBusy} onClick={() => { void look(); }} data-automation-id="settings.desktop-import.look">Look for them</button>}
            </div>
            {found && !found.folder && <p className="pk-hint break-all" role="status">There are none in {found.looked?.join(' or ')}.</p>}
            {found?.folder && !isDone && (
                <>
                    <p className="pk-hint break-all">Found in {found.folder}</p>
                    {found.preferences.length > 0 && (
                        <label className="pk-switch">
                            <span><span className="pk-card__title" style={{ display: 'block' }}>Preferences and presets ({found.preferences.length})</span><span className="pk-hint">Theme, shortcuts, presets, models, recent projects, local AI. They replace the ones here.</span></span>
                            <input type="checkbox" checked={hasPreferences} onChange={(event) => setHasPreferences(event.target.checked)} />
                        </label>
                    )}
                    {found.keys.map((owner) => (
                        <label key={owner} className="pk-switch">
                            <span><span className="pk-card__title" style={{ display: 'block' }}>{KEY_NAMES[owner]} key</span>{isHere(owner) && <span className="pk-hint">There is one here already. It would be replaced.</span>}</span>
                            <input type="checkbox" checked={keys.includes(owner)} onChange={(event) => setKeys((now) => (event.target.checked ? [...now, owner] : now.filter((entry) => entry !== owner)))} />
                        </label>
                    ))}
                    <div className="pk-card__head">
                        <span className="pk-hint">The keys go from the desktop app to the server of this one, and are not shown.</span>
                        <button type="button" className="edit-text-btn edit-text-btn--primary" disabled={isBusy || (!hasPreferences && !keys.length)} onClick={() => { void take(); }} data-automation-id="settings.desktop-import.take">Bring them</button>
                    </div>
                </>
            )}
            {refused.length > 0 && <p className="pk-hint" role="alert" style={{ color: 'var(--app-danger)' }}>Not brought: {refused.join(' ')}</p>}
            {isDone && (
                <div className="pk-card__head">
                    <span className="pk-hint" role="status">{Object.keys(brought).length ? 'Save your project first. The preferences are used when the page opens again.' : 'Done.'}</span>
                    <button type="button" className="edit-text-btn edit-text-btn--primary" disabled={isBusy} onClick={() => { void reopen(); }} data-automation-id="settings.desktop-import.reload">Open the page again</button>
                </div>
            )}
            {error && <p className="pk-hint" role="alert" style={{ color: 'var(--app-danger)' }}>{error}</p>}
        </div>
    );
};

export default DesktopSettingsImport;
