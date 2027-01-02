import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { setShowsPriceSuggestions, showsPriceSuggestions, subscribeSuggestions } from '../services/priceSuggestions.ts';
import { liveImageModelEnv, liveModelEnv } from '../services/modelAvailability';
import { loadModelToggles, MODEL_TOGGLES_EVENT, MODEL_TOGGLES_STORAGE_KEY, registeredModelLists, saveModelToggles } from '../services/modelToggles';
import { routeImageModelHost } from '../utils/imageModelHosts';
import { MODEL_HOST_LABELS, type KeyedHost, type ModelHost, type ModelToggles } from '../utils/modelHosts';
import { buildModelCatalog, setHostEnabled, setModelsEnabled, TOGGLEABLE_HOSTS, type CatalogModel } from '../utils/modelToggles';
import { routeVideoModelHost } from '../utils/videoModelHosts';

const KEYLESS_HOSTS: readonly ModelHost[] = ['studio', 'local'];

/** Only the Images workspace falls back from Gemini to Replicate (see ImageHostEnv.geminiReplicateFallback). */
const GEMINI_FALLBACK_SOURCES = new Set(['Images workspace']);

/**
 * Settings → Models: turn whole providers or single models off. A provider that is off gets no
 * request at all (its services refuse to submit); a model that is off leaves every picker and Auto.
 * Models are grouped by the provider that runs them now: the real routing with the real keys.
 */
const ModelTogglesSettingsSection: React.FC = () => {
    const [toggles, setToggles] = useState<ModelToggles>(() => loadModelToggles());
    const [unsaved, setUnsaved] = useState(false);
    const [query, setQuery] = useState('');
    const suggests = useSyncExternalStore(subscribeSuggestions, showsPriceSuggestions);

    useEffect(() => {
        const reload = () => setToggles(loadModelToggles());
        const onStorage = (event: StorageEvent) => { if (event.key === MODEL_TOGGLES_STORAGE_KEY) reload(); };
        window.addEventListener(MODEL_TOGGLES_EVENT, reload);
        window.addEventListener('storage', onStorage);
        return () => {
            window.removeEventListener(MODEL_TOGGLES_EVENT, reload);
            window.removeEventListener('storage', onStorage);
        };
    }, []);

    // Always from the latest stored value, so a change made in another window is not overwritten.
    const update = (change: (current: ModelToggles) => ModelToggles) => {
        const result = saveModelToggles(change(loadModelToggles()));
        setToggles(result.toggles);
        setUnsaved(!result.persisted);
    };

    const env = liveModelEnv();
    const hasKey = (host: ModelHost) => KEYLESS_HOSTS.includes(host) || env.hasKey(host as KeyedHost);

    const catalog = useMemo(() => {
        const video = { ...liveModelEnv(), toggles: undefined };
        const image = { ...liveImageModelEnv(), toggles: undefined };
        const imageWithFallback = { ...liveImageModelEnv({ geminiReplicateFallback: true }), toggles: undefined };
        return buildModelCatalog(registeredModelLists(), (kind, id, source) => (kind === 'video'
            ? routeVideoModelHost(id, video)
            : routeImageModelHost(id, GEMINI_FALLBACK_SOURCES.has(source) ? imageWithFallback : image)).host);
    }, []);

    // Every provider gets its switch, also those with no model in the pickers right now (LTX upscaling,
    // WaveSpeedAI while MAGI-2 runs on Sand AI, BytePlus): routing or a tool can still call them.
    const groups = useMemo(() => {
        const listed = new Set(catalog.map((group) => group.host));
        const extra = TOGGLEABLE_HOSTS.filter((host) => !listed.has(host)).map((host) => ({ host, models: [] as CatalogModel[] }));
        return [...catalog, ...extra];
    }, [catalog]);

    const needle = query.trim().toLowerCase();
    const shown = groups
        .map((group) => ({ ...group, models: needle ? group.models.filter((model) => `${model.label} ${model.ids.join(' ')} ${MODEL_HOST_LABELS[group.host]}`.toLowerCase().includes(needle)) : group.models }))
        .filter((group) => !needle || group.models.length > 0 || MODEL_HOST_LABELS[group.host].toLowerCase().includes(needle));
    const isModelOn = (model: CatalogModel) => model.ids.every((id) => !toggles.offModels.includes(id));
    const offCount = toggles.offHosts.length + toggles.offModels.length;

    return (
        <div className="pk-stack" data-testid="settings-models">
            <div className="settings__head">
                <h3>Models</h3>
                <p className="pk-hint">
                    A provider that is off gets no new request at all (images, video, audio, upscaling…), even with an API key; work already sent can still be collected. Google (Gemini) off stops its image and video models only: script and assistant text keep working. A model that is off leaves every model picker, Auto and the Smart router; tools that always use one fixed model (such as Storyboard Burst) follow only the provider switch.
                </p>
            </div>
            <div className="pk-card">
                <label className="pk-inline">Search
                    <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Seedance, Kling, fal…" aria-label="Search models" data-testid="settings-models-search" />
                </label>
                {unsaved && <p className="settings__error" role="alert">Could not save to this computer's storage: the switches apply until the app closes.</p>}
                {offCount > 0 && (
                    <div className="pk-card__head">
                        <span className="pk-hint">{toggles.offHosts.length} provider{toggles.offHosts.length === 1 ? '' : 's'} and {toggles.offModels.length} model id{toggles.offModels.length === 1 ? '' : 's'} turned off.</span>
                        <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => update(() => ({ offHosts: [], offModels: [] }))} data-testid="settings-models-reset">Turn everything on</button>
                    </div>
                )}
            </div>
            <div className="pk-card">
                <label className="pk-switch">
                    <span><span className="pk-card__title" style={{ display: 'block' }}>Show price suggestions</span><span className="pk-hint">A line under a price when the same take or image would cost less with another provider or model. Off: Compare prices is still there to open.</span></span>
                    <input type="checkbox" checked={suggests} onChange={(event) => setShowsPriceSuggestions(event.target.checked)} data-testid="settings-price-suggestions" />
                </label>
            </div>
            {shown.map((group) => {
                const hostOn = !toggles.offHosts.includes(group.host);
                const ids = group.models.flatMap((model) => model.ids);
                const onCount = group.models.filter(isModelOn).length;
                return (
                    <details key={group.host} className="pk-card" data-host={group.host} open={Boolean(needle)}>
                        <summary className="pk-card__head" style={{ cursor: 'pointer' }}>
                            <span>
                                <span className="pk-card__title">{MODEL_HOST_LABELS[group.host]}</span>{' '}
                                <span className="pk-hint">{!hostOn ? 'off' : group.models.length ? `${onCount} of ${group.models.length} models on` : 'no model in the pickers right now (tools may still use it)'}</span>{' '}
                                {!hasKey(group.host) && <span className="pk-chip">no key</span>}
                            </span>
                            <span className="pk-card__open" aria-hidden="true">›</span>
                        </summary>
                        <label className="pk-switch">
                            <span><span className="pk-card__title" style={{ display: 'block' }}>Use {MODEL_HOST_LABELS[group.host]}</span><span className="pk-hint">Off: no request is sent to it and none of its models are offered, whatever the switches below say.</span></span>
                            <input type="checkbox" checked={hostOn} onChange={(event) => { const on = event.target.checked; update((current) => setHostEnabled(current, group.host, on)); }} data-testid={`settings-models-host-${group.host}`} />
                        </label>
                        {group.models.length > 0 && (
                            <div className="pk-card__head">
                                <span className="pk-hint">{needle ? 'Matching models' : 'Models'}</span>
                                <span className="pk-actions">
                                    <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => update((current) => setModelsEnabled(current, ids, true))} disabled={!hostOn}>All on</button>
                                    <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => update((current) => setModelsEnabled(current, ids, false))} disabled={!hostOn}>All off</button>
                                </span>
                            </div>
                        )}
                        {group.models.map((model) => (
                            <label key={model.key} className="pk-switch" style={{ opacity: hostOn ? 1 : 0.5 }} title={model.ids.join(', ')}>
                                <span>
                                    <span className="pk-card__title" style={{ display: 'block' }}>{model.label}</span>
                                    <span className="pk-hint">{model.kind === 'video' ? 'Video' : 'Image'} · {model.sources.join(', ')}{model.ids.length > 1 ? ` · ${model.ids.length} variants` : ''}</span>
                                </span>
                                <input
                                    type="checkbox"
                                    checked={hostOn && isModelOn(model)}
                                    disabled={!hostOn}
                                    onChange={(event) => { const on = event.target.checked; update((current) => setModelsEnabled(current, model.ids, on)); }}
                                    data-model-key={model.key}
                                    data-model-ids={model.ids.join(' ')}
                                    aria-label={`${model.label} (${MODEL_HOST_LABELS[group.host]})`}
                                />
                            </label>
                        ))}
                    </details>
                );
            })}
            {shown.length === 0 && <p className="pk-hint">No model matches “{query}”.</p>}
        </div>
    );
};

export default ModelTogglesSettingsSection;
