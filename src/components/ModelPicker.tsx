import React, { useEffect, useRef, useState } from 'react';
import { BLOCKED_MARKS, type GroupedModels, type ModelHost } from '../utils/modelHosts';
import { useModelTogglesVersion } from './useModelTogglesVersion';

export type ModelPickerOption = { id: string; label: string; provider: string; icon?: string; goodFor?: string; badge?: string };

type Props<T extends ModelPickerOption> = {
    options: readonly T[];
    value: string;
    onChange: (id: T['id']) => void;
    /** Groups the options by the provider that runs them; called on every render, so keys added in Settings are seen. */
    group: (options: readonly T[], selectedId: string) => GroupedModels<T>;
    /** Prefix of the data-testid attributes (`<prefix>`, `<prefix>-filters`, `<prefix>-hidden`). */
    testId?: string;
    /** Minimum width of the trigger, e.g. 'min-w-[220px]'. */
    minWidthClass?: string;
};

const badgeClass = (badge: string) => (badge.includes('Recommended')
    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
    : badge.includes('Cheapest')
        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
        : 'bg-sky-500/20 text-sky-300 border border-sky-500/30');

const ModelIcon: React.FC<{ option: ModelPickerOption; size: 'sm' | 'lg' }> = ({ option, size }) => {
    const box = size === 'sm' ? 'w-4 h-4' : 'w-8 h-8 mt-0.5';
    if (option.icon) return <img src={option.icon} className={`${box} rounded object-contain bg-black/40 border border-gray-800`} alt="" />;
    return (
        <div className={`${box} rounded bg-gray-800 flex items-center justify-center flex-shrink-0 border border-gray-700`}>
            <span className={`${size === 'sm' ? 'text-[9px]' : 'text-xs'} uppercase font-bold text-gray-400`}>{(option.provider || option.label)[0]}</span>
        </div>
    );
};

/**
 * Model picker shared by every model list: models grouped by the provider that runs them, a
 * provider filter, and only providers that can run (API key present, route allowed). A selected
 * model that cannot run stays visible with the reason, so a saved choice is never silently swapped.
 */
export function ModelPicker<T extends ModelPickerOption>({ options, value, onChange, group, testId = 'model-picker', minWidthClass = 'min-w-[260px]' }: Props<T>) {
    /** Under its left edge, or its right one where it would leave the page. */
    const [toLeft, setToLeft] = useState(false);
    const [open, setOpen] = useState(false);
    useModelTogglesVersion(); // re-render when Settings → Models changes
    const [filter, setFilter] = useState<ModelHost | 'all'>('all');
    const rootRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLDivElement>(null);
    // Not memoised: keys live in localStorage, so every render (cheap, ~45 models) sees Settings changes.
    const grouped = group(options, value);
    const current = options.find((option) => option.id === value);
    const activeFilter = filter !== 'all' && grouped.groups.some((group) => group.host === filter) ? filter : 'all';
    const visibleGroups = activeFilter === 'all' ? grouped.groups : grouped.groups.filter((group) => group.host === activeFilter);
    const hiddenCount = grouped.hidden.reduce((sum, entry) => sum + entry.count, 0);

    useEffect(() => {
        if (!open) return undefined;
        const onPointer = (event: PointerEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            setOpen(false);
            triggerRef.current?.focus();
        };
        document.addEventListener('pointerdown', onPointer);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onPointer);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    const toggle = () => {
        const { left = 0, right = 0 } = rootRef.current?.getBoundingClientRect() ?? {};
        const width = document.documentElement.clientWidth;
        setToLeft(left + 360 > width && right > width - left);
        setOpen(!open);
    };

    const pick = (id: T['id']) => {
        onChange(id);
        setOpen(false);
        triggerRef.current?.focus();
    };

    const row = (option: T, note?: string) => (
        <div
            key={option.id}
            role="option"
            aria-selected={value === option.id}
            data-model-id={option.id}
            tabIndex={0}
            onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(option.id); } }}
            className={`p-2 cursor-pointer hover:bg-indigo-900/40 border-b border-gray-800/80 last:border-0 flex items-start gap-2 transition-colors ${value === option.id ? 'bg-indigo-950/40' : ''}`}
            onClick={() => pick(option.id)}
        >
            <ModelIcon option={option} size="lg" />
            <div className="flex flex-col flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                    <span className={`text-[11px] font-bold ${value === option.id ? 'text-indigo-300' : 'text-gray-200'}`}>{option.label}</span>
                    {option.badge && <span className={`text-[8px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap ${badgeClass(option.badge)}`}>{option.badge}</span>}
                </div>
                {note && <span className="text-[10px] text-amber-300 mt-0.5">{note}</span>}
                {option.goodFor && <span className="text-[10px] text-indigo-200/60 mt-0.5 leading-snug break-words pr-1">{option.goodFor}</span>}
            </div>
        </div>
    );

    return (
        <div ref={rootRef} className={`relative z-10 w-full ${minWidthClass}`} data-testid={testId}>
            <div
                ref={triggerRef}
                role="button"
                tabIndex={0}
                aria-haspopup="listbox"
                aria-expanded={open}
                className="app-input cursor-pointer flex items-center justify-between bg-gray-900 border-gray-700 hover:border-indigo-500/50 py-1.5 px-2 rounded"
                onClick={toggle}
                onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); } }}
            >
                <div className="flex items-center gap-2 min-w-0">
                    {current && <ModelIcon option={current} size="sm" />}
                    <span className="text-gray-200 text-xs font-bold truncate">{current?.label || value}</span>
                    {grouped.selectedUnavailable && <span className="text-[9px] font-bold text-amber-300 whitespace-nowrap" title={grouped.selectedUnavailable.reason}>{BLOCKED_MARKS[grouped.selectedUnavailable.blockedBy]}</span>}
                </div>
                <span className="text-gray-500 text-[10px] text-opacity-70 ml-2">▼</span>
            </div>
            {open && (
                <div className={`absolute top-full ${toLeft ? 'right-0' : 'left-0'} mt-1 w-[360px] max-w-[calc(100vw-2rem)] bg-gray-900 border border-indigo-500/30 rounded shadow-2xl shadow-indigo-900/10 flex flex-col max-h-[420px]`}>
                    {grouped.groups.length > 1 && (
                        <div className="flex flex-wrap gap-1 p-2 border-b border-gray-800" data-testid={`${testId}-filters`}>
                            {[{ host: 'all' as const, label: 'All' }, ...grouped.groups.map((group) => ({ host: group.host, label: `${group.label} (${group.options.length})` }))].map((chip) => (
                                <button
                                    key={chip.host}
                                    type="button"
                                    data-host={chip.host}
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${activeFilter === chip.host ? 'bg-indigo-600/40 border-indigo-400/60 text-indigo-100' : 'bg-gray-950/60 border-gray-700 text-gray-400 hover:text-gray-200'}`}
                                    aria-pressed={activeFilter === chip.host}
                                    onClick={() => setFilter(chip.host)}
                                >
                                    {chip.label}
                                </button>
                            ))}
                        </div>
                    )}
                    <div className="overflow-y-auto" role="listbox">
                        {grouped.selectedUnavailable && (
                            <div data-host="selected">
                                <div className="sticky top-0 z-10 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-amber-300 bg-gray-800 border-b border-gray-800">Selected, cannot run</div>
                                {row(grouped.selectedUnavailable.option, grouped.selectedUnavailable.reason)}
                            </div>
                        )}
                        {visibleGroups.map((group) => (
                            <div key={group.host} data-host={group.host}>
                                <div className="sticky top-0 z-10 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-gray-400 bg-gray-800 border-b border-gray-800">{group.label}</div>
                                {group.options.map((option) => row(option))}
                            </div>
                        ))}
                    </div>
                    {(hiddenCount > 0 || grouped.routeBlocked > 0 || grouped.turnedOff > 0) && (
                        <div className="px-2 py-1.5 text-[10px] text-gray-500 border-t border-gray-800 space-y-0.5" data-testid={`${testId}-hidden`}>
                            {hiddenCount > 0 && <div>{hiddenCount} model{hiddenCount === 1 ? '' : 's'} hidden: no API key for {grouped.hidden.map((entry) => entry.label).join(', ')}. Add keys in Settings → API keys.</div>}
                            {grouped.routeReasons.map((reason) => <div key={reason}>Hidden: {reason}.</div>)}
                            {grouped.turnedOff > 0 && <div>{grouped.turnedOff} model{grouped.turnedOff === 1 ? '' : 's'} turned off in Settings → Models.</div>}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
