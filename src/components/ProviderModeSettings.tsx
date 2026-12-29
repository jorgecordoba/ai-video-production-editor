import React, { useEffect, useState } from 'react';
import { backend } from '../backend/client.ts';
import type { ProviderModeState } from '../utils/providerMode';

/** Settings → Startup: the mock mode, for the next start (#124). */
const ProviderModeSettings: React.FC = () => {
    const bridge = backend().providerMode;
    const [state, setState] = useState<ProviderModeState | null>(null);
    const [error, setError] = useState('');
    useEffect(() => { bridge?.get().then(setState).catch(() => undefined); }, [bridge]);
    if (!bridge || !state) return null;
    const isFixed = state.ceiling === 'mock';
    const choose = (isMock: boolean) => {
        setError('');
        bridge.choose(isMock ? 'mock' : 'live').then(setState).catch(() => setError('The choice could not be saved.'));
    };
    return (
        <div className="pk-card" data-automation-id="settings.provider-mode">
            <label className="pk-switch">
                <span>
                    <span className="pk-card__title" style={{ display: 'block' }}>Mock mode</span>
                    <span className="pk-hint">Try everything for $0: the app answers the providers itself, with media that says MOCK. Cloud copies, web libraries, downloads and local agents are off meanwhile. Your keys stay as they are.</span>
                </span>
                <input type="checkbox" checked={state.chosen === 'mock'} disabled={isFixed} onChange={(event) => choose(event.target.checked)} />
            </label>
            {isFixed && <p className="pk-hint">Set by PROVIDER_MODE where the app is started.</p>}
            {state.chosen !== state.mode && <p className="pk-hint" role="status">To change to the {state.chosen} mode: save your project (Ctrl+S), stop the server, start it again (npm start, or docker compose restart), and open the app with the new address that it writes. This page cannot go on after that, and loading it again is not enough.</p>}
            {error && <p className="pk-hint" role="alert" style={{ color: 'var(--app-danger)' }}>{error}</p>}
        </div>
    );
};

export default ProviderModeSettings;
