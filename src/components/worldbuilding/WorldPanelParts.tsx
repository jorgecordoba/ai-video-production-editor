import React, { useEffect, useRef, useState } from 'react';
import type {
  WorldbuildingEnvironment,
  WorldbuildingMapRegionKind,
} from '../../types';
import {
  WORLD_ENVIRONMENT_CONTAINER_OPTIONS,
  WORLD_REGION_KIND_OPTIONS,
} from '../../data/worldbuildingTypes';
import {
  type WorldTemplate,
} from '../../data/worldbuildingPresets';
import {
  AddIcon,
  SearchIcon,
  SparklesIcon,
  TrashIcon,
  XIcon,
} from '../icons';

export const clampPercent = (value: number) => Math.max(4, Math.min(96, Math.round(value)));

export const kindLabel = (kind: WorldbuildingMapRegionKind) =>
  WORLD_REGION_KIND_OPTIONS.find((option) => option.value === kind)?.label || kind;

export const containerLabel = (type: WorldbuildingEnvironment['containerType']) =>
  WORLD_ENVIRONMENT_CONTAINER_OPTIONS.find((option) => option.value === type)?.label || type;

export const toggleListValue = (current: string, chip: string) => {
  const parts = current.split(',').map((part) => part.trim()).filter(Boolean);
  const exists = parts.some((part) => part.toLowerCase() === chip.toLowerCase());
  const next = exists ? parts.filter((part) => part.toLowerCase() !== chip.toLowerCase()) : [...parts, chip];
  return next.join(', ');
};

export const hasChip = (current: string, chip: string) =>
  current.split(',').map((part) => part.trim().toLowerCase()).includes(chip.toLowerCase());

/* ─── Small building blocks ─── */

export const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode; className?: string }> = ({ label, hint, children, className }) => (
  <label className={`wb-field ${className || ''}`}>
    <span className="wb-field__label">
      {label}
      {hint && <small>{hint}</small>}
    </span>
    {children}
  </label>
);

export const Chips: React.FC<{ items: string[]; value: string; onToggle: (chip: string) => void; limit?: number }> = ({ items, value, onToggle, limit = 8 }) => {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? items : items.slice(0, limit);
  return (
    <div className="wb-chips">
      {visible.map((chip) => (
        <button key={chip} type="button" className={`wb-chip ${hasChip(value, chip) ? 'wb-chip--on' : ''}`} onClick={() => onToggle(chip)}>
          {chip}
        </button>
      ))}
      {items.length > limit && (
        <button type="button" className="wb-chip wb-chip--more" onClick={() => setExpanded((prev) => !prev)}>
          {expanded ? 'Less' : `+${items.length - limit} more`}
        </button>
      )}
    </div>
  );
};

export type ListRow = { id: string; name: string; meta?: string; color?: string };

export const MasterList: React.FC<{
  title: string;
  rows: ListRow[];
  selectedId: string;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onBrowse: () => void;
  addLabel?: string;
  emptyHint: string;
  addMenu?: React.ReactNode;
}> = ({ title, rows, selectedId, onSelect, onAdd, onBrowse, addLabel = 'New', emptyHint, addMenu }) => (
  <aside className="wb-list">
    <div className="wb-list__head">
      <span className="wb-list__title">{title} <small>{rows.length}</small></span>
      <div className="wb-list__actions">
        {addMenu || (
          <button type="button" className="wb-icon-btn" onClick={onAdd} title={`${addLabel} ${title.toLowerCase().replace(/s$/, '')}`}>
            <AddIcon className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
    <div className="wb-list__rows">
      {rows.length === 0 && <p className="wb-list__empty">{emptyHint}</p>}
      {rows.map((row) => (
        <button key={row.id} type="button" className={`wb-row ${row.id === selectedId ? 'wb-row--active' : ''}`} onClick={() => onSelect(row.id)}>
          <span className="wb-row__dot" style={{ background: row.color || 'var(--app-accent)' }} />
          <span className="wb-row__text">
            <span className="wb-row__name">{row.name || 'Untitled'}</span>
            {row.meta && <span className="wb-row__meta">{row.meta}</span>}
          </span>
        </button>
      ))}
    </div>
    <button type="button" className="wb-list__browse" onClick={onBrowse}>
      <SparklesIcon className="w-3.5 h-3.5" />
      Browse presets
    </button>
  </aside>
);

export const DetailHeader: React.FC<{ name: string; placeholder: string; onName: (value: string) => void; onDelete: () => void; badge?: string; color?: string; onColor?: (value: string) => void }> = ({ name, placeholder, onName, onDelete, badge, color, onColor }) => (
  <div className="wb-detail__head">
    {onColor && (
      <label className="wb-swatch" title="Colour" style={{ background: color || 'var(--app-accent)' }}>
        <input type="color" value={/^#[0-9a-f]{6}$/i.test(color || '') ? color : '#7c8cff'} onChange={(event) => onColor(event.target.value)} />
      </label>
    )}
    <input className="wb-detail__name" value={name} onChange={(event) => onName(event.target.value)} placeholder={placeholder} />
    {badge && <span className="wb-badge">{badge}</span>}
    <button type="button" className="wb-icon-btn wb-icon-btn--danger" onClick={onDelete} title="Delete">
      <TrashIcon className="w-4 h-4" />
    </button>
  </div>
);

export const EmptyDetail: React.FC<{ title: string; hint: string; action?: React.ReactNode }> = ({ title, hint, action }) => (
  <div className="wb-detail wb-detail--empty">
    <p className="wb-detail__empty-title">{title}</p>
    <p className="wb-detail__empty-hint">{hint}</p>
    {action}
  </div>
);

export type SheetItem = { id: string; name: string; subtitle: string; meta?: string; color?: string; gradient?: string; tags?: string[] };

export const PresetSheet: React.FC<{
  title: string;
  description: string;
  items: SheetItem[];
  onPick: (id: string) => void;
  onClose: () => void;
  pickLabel?: string;
  large?: boolean;
}> = ({ title, description, items, onPick, onClose, pickLabel = 'Add', large = false }) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    const handler = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);
  const normalized = query.trim().toLowerCase();
  const filtered = normalized
    ? items.filter((item) => [item.name, item.subtitle, item.meta, ...(item.tags || [])].filter(Boolean).join(' ').toLowerCase().includes(normalized))
    : items;
  return (
    <div className="wb-overlay" onClick={onClose}>
      <div className="wb-sheet-modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-label={title}>
        <div className="wb-sheet-modal__head">
          <div>
            <h3>{title}</h3>
            <p>{description}</p>
          </div>
          <button type="button" className="wb-icon-btn" onClick={onClose} title="Close (Esc)"><XIcon className="w-4 h-4" /></button>
        </div>
        <div className="wb-search">
          <SearchIcon className="w-4 h-4" />
          <input ref={inputRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search presets" />
        </div>
        <div className={`wb-preset-grid ${large ? 'wb-preset-grid--large' : ''}`}>
          {filtered.length === 0 && <p className="wb-list__empty">Nothing matches that search.</p>}
          {filtered.map((item) => (
            <button key={item.id} type="button" className="wb-preset" onClick={() => onPick(item.id)}>
              {item.gradient ? (
                <span className="wb-preset__art" style={{ background: item.gradient }} />
              ) : (
                <span className="wb-preset__dot" style={{ background: item.color || 'var(--app-accent)' }} />
              )}
              <span className="wb-preset__text">
                <span className="wb-preset__name">{item.name}</span>
                <span className="wb-preset__sub">{item.subtitle}</span>
                {item.meta && <span className="wb-preset__meta">{item.meta}</span>}
              </span>
              <span className="wb-preset__cta">{pickLabel}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export const TemplateCard: React.FC<{ template: WorldTemplate; onPick: () => void; active?: boolean }> = ({ template, onPick, active }) => (
  <button type="button" className={`wb-template ${active ? 'wb-template--active' : ''}`} onClick={onPick}>
    <span className="wb-template__art" style={{ background: template.gradient }} />
    <span className="wb-template__body">
      <span className="wb-template__name">{template.name}</span>
      <span className="wb-template__tag">{template.tagline}</span>
      <span className="wb-template__meta">{template.regions.length} regions · {template.factions.length} factions · {template.environments.length} places</span>
    </span>
  </button>
);
