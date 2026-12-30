import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { ReferenceItem } from '../../../types.ts';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { chooseAngles, chooseReferences, getAskedPrompts, getLookalikes, isChosen, stateInBatch, type getAnglesToMake } from '../../conceptBatch.ts';
import { hub } from '../../state.ts';
import { anglesRow, type BatchFilter } from '../../conceptBatchRows.ts';

type Row = { key: string; name: string; tone: string; says: string; isIn: boolean; /** Why it cannot be ticked. */ problem?: string; onTick: (isIn: boolean) => void };
type Group = { key: string; label: string; total: number; rows: Row[]; /** Those the box of the group ticks. */ tickable: Row[] };

const SAYS = { making: 'Making its image…', writing: 'Writing…', failed: 'Failed', written: 'Written', out: 'Left out', image: 'Image made', empty: 'No prompt', ready: 'Ready' };

const listRows = (groups: Array<{ label: string; type: string; all: ReferenceItem[]; shown: ReferenceItem[] }>, angles: ReturnType<typeof getAnglesToMake>): Group[] => {
    const { conceptBatch } = hub.get();
    const { repeats } = getLookalikes();
    const rowOf = (reference: ReferenceItem): Row => {
        const state = stateInBatch(reference);
        const isIn = isChosen(conceptBatch, reference);
        const isRepeat = repeats.has(reference.id) && !reference.imageUrl;
        return {
            key: reference.id,
            name: reference.name || 'Untitled',
            tone: isRepeat && isIn && (state === 'empty' || state === 'ready') ? 'repeat' : state,
            says: `${isIn && reference.imageUrl ? 'Made again · ' : ''}${isRepeat && (state === 'empty' || state === 'ready' || state === 'out') ? `${state === 'out' ? 'Left out · duplicate' : `Duplicate? · ${SAYS[state].toLowerCase()}`}` : SAYS[state]}`,
            isIn,
            onTick: (to) => chooseReferences([reference.id], to),
        };
    };
    return [
        ...groups.map(({ label, type, all, shown }) => {
            const rows = all.map(rowOf);
            const isShown = new Set(shown.map(({ id }) => id));
            // Ticking a group never asks again for what is already made: that is said one by one.
            return { key: type, label, total: all.length, rows: rows.filter(({ key }) => isShown.has(key)), tickable: rows.filter((row, index) => !all[index].imageUrl || row.isIn) };
        }),
        ...(angles.length ? [(() => {
            const rows = angles.map(({ character, jobs, problem }): Row => {
                const isIn = !problem && conceptBatch.angles.includes(character.id);
                return {
                    key: anglesRow(character.id), name: character.name || 'Untitled', isIn, problem,
                    tone: character.isGeneratingAngles ? 'making' : problem ? 'failed' : isIn ? 'ready' : 'out',
                    says: character.isGeneratingAngles ? 'Making its angles…' : problem ? 'Cannot be made' : `${jobs.length} missing`,
                    onTick: (to) => chooseAngles([character.id], to),
                };
            });
            return { key: 'angles', label: 'Character angles', total: rows.length, rows, tickable: rows.filter(({ problem }) => !problem) };
        })()] : []),
    ];
};

const Box = ({ isIn, isMixed, isDisabled, onTick }: { isIn: boolean; isMixed?: boolean; isDisabled?: boolean; onTick: (isIn: boolean) => void }) => (
    // For the mouse: the row says it and has the keys.
    <input type="checkbox" tabIndex={-1} aria-hidden="true" onMouseDown={(event) => event.preventDefault()} checked={isIn} disabled={isDisabled} ref={(box) => { if (box) box.indeterminate = Boolean(isMixed); }} onClick={(event) => event.stopPropagation()} onChange={(event) => onTick(event.target.checked)} />
);

/** The references by kind: what is made, and how each one is. */
export const BatchTree = observer(function BatchTree({ groups, angles, active, onPick, filter, onFilter, search, onSearch }: {
    groups: Array<{ label: string; type: ReferenceItem['type']; all: ReferenceItem[]; shown: ReferenceItem[] }>;
    angles: ReturnType<typeof getAnglesToMake>;
    active: string | null;
    onPick: (row: string) => void;
    filter: BatchFilter;
    onFilter: (filter: BatchFilter) => void;
    search: string;
    onSearch: (text: string) => void;
}) {
    const { references } = projectStore.get();
    const { conceptBatch } = hub.get();
    const { repeats, otherTimes } = getLookalikes();
    const { written, failed } = getAskedPrompts();
    const list = listRows(groups, angles).filter(({ rows }) => rows.length > 0 || (filter === 'all' && !search.trim()));
    // Nothing to make in it when the window opened: out of the way.
    const [folded, setFolded] = useState<Record<string, boolean>>(() => Object.fromEntries(list.map(({ key, rows }) => [key, !rows.some(({ isIn }) => isIn)])));
    const [focused, setFocused] = useState<string | null>(null);
    const isFolded = (key: string) => Boolean(folded[key]) && filter === 'all' && !search.trim();
    const chosen = references.filter((reference) => isChosen(conceptBatch, reference));
    const repeated = chosen.filter(({ id, imageUrl }) => repeats.has(id) && !imageUrl);
    const times = chosen.filter(({ id, imageUrl }) => otherTimes.has(id) && !imageUrl).length;
    const attention = references.filter((reference) => ['empty', 'failed'].includes(stateInBatch(reference)) || (repeats.has(reference.id) && !reference.imageUrl && isChosen(conceptBatch, reference))).length;
    const filters: Array<[BatchFilter, string, number]> = [['all', 'All', references.length], ['attention', 'Needs attention', attention], ['chosen', 'Selected', chosen.length + conceptBatch.angles.length]];
    if (written.length + failed.length > 0) filters.push(['written', 'Just written', written.length + failed.length]);
    const tree = useRef<HTMLDivElement>(null);
    useEffect(() => { [...tree.current!.querySelectorAll('[data-row]')].find((row) => row.getAttribute('data-row') === active)?.scrollIntoView({ block: 'nearest' }); }, [active]);
    const keys = list.flatMap(({ key, rows }) => [`group:${key}`, ...(isFolded(key) ? [] : rows.map((row) => row.key))]);
    const stop = focused && keys.includes(focused) ? focused : active && keys.includes(active) ? active : keys[0];

    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]')];
        const at = items.indexOf(event.target as HTMLElement);
        if (at < 0) return;
        const key = items[at].dataset.row!;
        const group = list.find((item) => `group:${item.key}` === key);
        const go = (to: HTMLElement | undefined) => to?.focus();
        const fold = (to: boolean) => group && setFolded((now) => ({ ...now, [group.key]: to }));
        if (event.key === 'ArrowDown') go(items[at + 1]);
        else if (event.key === 'ArrowUp') go(items[at - 1]);
        else if (event.key === 'Home') go(items[0]);
        else if (event.key === 'End') go(items.at(-1));
        else if (event.key === 'ArrowRight') { if (group && isFolded(group.key)) fold(false); else if (group) go(items[at + 1]); }
        else if (event.key === 'ArrowLeft') { if (group) fold(true); else go(items.slice(0, at).reverse().find((item) => item.dataset.row!.startsWith('group:'))); }
        else if (event.key === ' ') items[at].querySelector<HTMLInputElement>('input')?.click();
        else if (event.key === 'Enter') { if (group) fold(!isFolded(group.key)); else onPick(key); }
        else return;
        event.preventDefault();
    };
    return (
        <aside className="batch-tree" aria-label="What to make">
            <div className="batch-tree__controls">
                <input type="search" value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Filter by name…" aria-label="Filter by name" className="app-input batch-tree__search" />
                <div className="batch-filters" role="group" aria-label="Filter by state">
                    {filters.map(([id, name, count]) => <button key={id} type="button" className="pk-chip char-pick" aria-pressed={filter === id} onClick={() => onFilter(id)}>{name} {count}</button>)}
                </div>
                {repeated.length > 0 && (
                    <div className="batch-dup-bar" data-testid="batch-duplicates">
                        <span><strong>{repeated.length} possible duplicate{repeated.length === 1 ? '' : 's'}</strong> selected</span>
                        <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={() => chooseReferences(repeated.map(({ id }) => id), false)}>Leave out</button>
                    </div>
                )}
                {times > 0 && <p className="pk-hint">{times === 1 ? '1 place is' : `${times} places are`} here also at another time of the day.</p>}
            </div>
            {list.length === 0 && <p className="pk-hint batch-tree__none">Nothing here with this filter.</p>}
            <div ref={tree} className="batch-tree__list" role="tree" aria-label="References" aria-multiselectable="true" onKeyDown={onKeyDown}>
                {list.map(({ key, label, total, rows, tickable }) => {
                    const isIn = tickable.filter((row) => row.isIn).length;
                    const isAll = isIn > 0 && isIn === tickable.length;
                    const row = `group:${key}`;
                    return (
                        <div key={key} role="none" className="batch-group">
                            <div
                                role="treeitem" aria-level={1} aria-expanded={!isFolded(key)} aria-checked={isAll ? true : isIn > 0 ? 'mixed' : false} aria-label={`${label}, ${isIn} of ${total} selected`}
                                data-row={row} tabIndex={stop === row ? 0 : -1} onFocus={() => setFocused(row)} className="batch-group__head"
                                onClick={() => setFolded((now) => ({ ...now, [key]: !isFolded(key) }))}
                            >
                                <Box isIn={isAll} isMixed={isIn > 0 && !isAll} isDisabled={tickable.length === 0} onTick={(to) => tickAll(key, tickable, to)} />
                                <span className="batch-group__chev" aria-hidden="true">{isFolded(key) ? '›' : '⌄'}</span>
                                <span>{label}</span>
                                <span className="batch-group__count">{isIn}/{total}</span>
                            </div>
                            {!isFolded(key) && (
                                <div role="group" className="batch-group__items">
                                    {rows.map((item) => (
                                        <div
                                            key={item.key} role="treeitem" aria-level={2} aria-checked={item.isIn} aria-current={item.key === active || undefined} aria-label={`${item.name}, ${item.says}`}
                                            data-row={item.key} tabIndex={stop === item.key ? 0 : -1} onFocus={() => { setFocused(item.key); onPick(item.key); }} onClick={() => onPick(item.key)}
                                            className={`batch-row ${item.key === active ? 'is-active' : ''} ${item.isIn ? '' : 'is-excluded'}`}
                                        >
                                            <Box isIn={item.isIn} isDisabled={Boolean(item.problem)} onTick={item.onTick} />
                                            <span className="batch-row__text">
                                                <span className="batch-row__name" title={item.name}>{item.name}</span>
                                                <span className={`batch-row__state batch-row__state--${item.tone}`}>
                                                    {item.tone === 'making' || item.tone === 'writing' ? <span className="pk-spinner batch-row__spin" aria-hidden="true" /> : <span className="batch-dot" aria-hidden="true" />}
                                                    {item.says}
                                                </span>
                                            </span>
                                        </div>
                                    ))}
                                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </aside>
    );
});

const tickAll = (key: string, rows: Row[], isIn: boolean) => {
    if (key === 'angles') chooseAngles(rows.map((row) => row.key.slice('angles:'.length)), isIn);
    else chooseReferences(rows.map((row) => row.key), isIn);
};
