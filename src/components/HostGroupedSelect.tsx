import React from 'react';
import type { GroupedModels } from '../utils/modelHosts';
import { useModelTogglesVersion } from './useModelTogglesVersion';

type Option = { id: string; label: string };

/**
 * Native `<select>` version of ModelPicker for small model lists: one optgroup per provider that
 * runs the models, providers that cannot run left out, and a selected model that cannot run kept
 * with its reason. Pseudo-options such as "Same as image model" go in `leading` and are always shown.
 */
export function HostGroupedSelect({ options, value, onChange, group, leading = [], className, title, groupLabel }: {
    options: readonly Option[];
    value: string;
    onChange: (id: string) => void;
    group: (options: readonly (Option & { provider: string })[], selectedId: string) => GroupedModels<Option & { provider: string }>;
    leading?: readonly Option[];
    className?: string;
    title?: string;
    /** Rename a group heading, e.g. Local → "Local (download in Local AI)". */
    groupLabel?: (host: string, label: string) => string;
}) {
    useModelTogglesVersion(); // re-render when Settings → Models changes
    const leadingIds = new Set(leading.map((option) => option.id));
    const grouped = group(options.filter((option) => !leadingIds.has(option.id)).map((option) => ({ ...option, provider: '' })), value);
    const hidden = grouped.hidden.reduce((sum, entry) => sum + entry.count, 0);
    const hint = [
        hidden > 0 ? `${hidden} hidden: no API key for ${grouped.hidden.map((entry) => entry.label).join(', ')}` : '',
        ...grouped.routeReasons.map((reason) => `Hidden: ${reason}`),
        grouped.turnedOff > 0 ? `${grouped.turnedOff} turned off in Settings → Models` : '',
    ].filter(Boolean).join(' · ');
    return (
        <select value={value} onChange={(event) => onChange(event.target.value)} className={className} title={[title, hint].filter(Boolean).join(' · ')}>
            {leading.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            {grouped.selectedUnavailable && (
                <optgroup label="Selected, cannot run">
                    <option value={grouped.selectedUnavailable.option.id}>{grouped.selectedUnavailable.option.label} ({grouped.selectedUnavailable.reason})</option>
                </optgroup>
            )}
            {grouped.groups.map((entry) => (
                <optgroup key={entry.host} label={groupLabel ? groupLabel(entry.host, entry.label) : entry.label}>
                    {entry.options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                </optgroup>
            ))}
        </select>
    );
}
