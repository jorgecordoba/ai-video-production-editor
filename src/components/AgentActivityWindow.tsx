import React, { useEffect, useMemo, useRef, useState } from 'react';
import { agentActivity, isTurnActive, type AgentActivityItem, type AgentTurn } from '../services/agentActivity';
import { cancelLocalAgentWrite } from '../services/agentWriterClient';

/** Turns of this session (newest first), live. */
export const useAgentTurns = () => {
  const [turns, setTurns] = useState<AgentTurn[]>(() => agentActivity.get());
  useEffect(() => agentActivity.subscribe(setTurns), []);
  return turns;
};

/** How long the window stays after the last turn ends (unless pinned or under the pointer). */
const AUTO_HIDE_MS = 6000;

const STATUS_LABELS: Record<AgentTurn['status'], string> = {
  queued: 'Waiting for a slot',
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

const formatDuration = (turn: AgentTurn, now: number) => {
  const from = turn.startedAt ?? turn.queuedAt;
  const seconds = Math.max(0, Math.round(((turn.finishedAt ?? now) - from) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

const formatClock = (time: number) => new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

const ActivityItem: React.FC<{ item: AgentActivityItem; last: boolean; active: boolean }> = ({ item, last, active }) => {
  if (item.kind === 'text') return <div className="agent-activity__text">{item.text}</div>;
  if (item.kind === 'thought') {
    return (
      <details className="agent-activity__thought" open={last && active}>
        <summary>Thinking</summary>
        <div className="agent-activity__thought-text">{item.text}</div>
      </details>
    );
  }
  if (item.kind === 'tool') {
    return (
      <div className={`agent-activity__tool agent-activity__tool--${item.status || 'pending'}`}>
        <span className="agent-activity__tool-tag">Tool</span>
        <span className="agent-activity__tool-title">{item.title || item.id}</span>
        {item.status && <span className="agent-activity__tool-status">{item.status.replace(/_/g, ' ')}</span>}
      </div>
    );
  }
  if (item.kind !== 'plan') return null;
  return (
    <ul className="agent-activity__plan">
      {item.entries.map((entry, index) => (
        <li key={index} className={`agent-activity__plan-entry agent-activity__plan-entry--${entry.status}`}>{entry.content}</li>
      ))}
    </ul>
  );
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * Floating Agent activity window: opens when a text step or the AI Writer starts an agent turn,
 * closes by itself a few seconds after the last one ends, and keeps this session's turns to look
 * back at. Reopen it from the "Agents" button in the toolbar.
 */
const AgentActivityWindow: React.FC<Props> = ({ open, onOpenChange }) => {
  const turns = useAgentTurns();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const seen = useRef(new Set<string>(turns.map((turn) => turn.id)));
  const logRef = useRef<HTMLDivElement | null>(null);
  const followRef = useRef(true);

  const activeCount = turns.filter(isTurnActive).length;

  // A new turn opens the window and is shown, unless the user is reading another one.
  useEffect(() => {
    const fresh = turns.filter((turn) => !seen.current.has(turn.id));
    fresh.forEach((turn) => seen.current.add(turn.id));
    if (!fresh.length) return;
    onOpenChange(true);
    setSelectedId((current) => {
      const currentTurn = turns.find((turn) => turn.id === current);
      return currentTurn && isTurnActive(currentTurn) ? current : (fresh.find(isTurnActive) || fresh[0]).id;
    });
  }, [turns, onOpenChange]);

  // Closes by itself once nothing runs.
  useEffect(() => {
    if (!open || pinned || hovered || activeCount > 0) return;
    const timer = window.setTimeout(() => onOpenChange(false), AUTO_HIDE_MS);
    return () => window.clearTimeout(timer);
  }, [open, pinned, hovered, activeCount, onOpenChange]);

  // Running durations tick.
  useEffect(() => {
    if (!open || activeCount === 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open, activeCount]);

  const selected = useMemo(() => turns.find((turn) => turn.id === selectedId) || turns[0] || null, [turns, selectedId]);

  // Keep the log scrolled to the newest output while the user has not scrolled up.
  useEffect(() => {
    const log = logRef.current;
    if (log && followRef.current) log.scrollTop = log.scrollHeight;
  }, [selected?.items, selected?.status]);
  useEffect(() => { followRef.current = true; }, [selected?.id]);

  if (!open) return null;

  return (
    <aside
      className="agent-activity"
      aria-label="Agent activity"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <header className="agent-activity__head">
        <span className={`status-dot ${activeCount > 0 ? 'status-dot--accent' : 'status-dot--muted'}`} />
        <span className="agent-activity__title">Agent activity</span>
        <span className="agent-activity__meta">{activeCount > 0 ? `${activeCount} running` : turns.length ? 'Nothing running' : 'No agent turns yet'}</span>
        <div className="agent-activity__head-actions">
          {turns.some((turn) => !isTurnActive(turn)) && (
            <button type="button" className="agent-activity__button" onClick={() => agentActivity.clearFinished()} title="Remove finished turns from the list">Clear</button>
          )}
          <button
            type="button"
            className={`agent-activity__button ${pinned ? 'agent-activity__button--on' : ''}`}
            onClick={() => setPinned((value) => !value)}
            aria-pressed={pinned}
            title={pinned ? 'Let the window close by itself' : 'Keep the window open'}
          >
            {pinned ? 'Pinned' : 'Pin'}
          </button>
          <button type="button" className="agent-activity__button" onClick={() => onOpenChange(false)} aria-label="Close" title="Close">×</button>
        </div>
      </header>
      <div className="agent-activity__body">
        <ul className="agent-activity__turns" role="listbox" aria-label="Agent turns">
          {turns.length === 0 && <li className="agent-activity__empty">Text steps and the AI Writer show up here when they use a terminal agent.</li>}
          {turns.map((turn) => (
            <li key={turn.id}>
              <button
                type="button"
                role="option"
                aria-selected={selected?.id === turn.id}
                className={`agent-activity__turn agent-activity__turn--${turn.status} ${selected?.id === turn.id ? 'agent-activity__turn--selected' : ''}`}
                onClick={() => setSelectedId(turn.id)}
                title={turn.label}
              >
                <span className="agent-activity__turn-label">{turn.label}</span>
                <span className="agent-activity__turn-meta">
                  <span className="agent-activity__turn-dot" />
                  {turn.agentLabel} · {formatDuration(turn, now)}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {selected && (
          <section className="agent-activity__detail" aria-label={selected.label}>
            <div className="agent-activity__detail-head">
              <div className="agent-activity__detail-title">
                <strong>{selected.label}</strong>
                <span>{selected.agentLabel} · {STATUS_LABELS[selected.status]} · {formatClock(selected.queuedAt)} · {formatDuration(selected, now)}</span>
              </div>
              {isTurnActive(selected) && (
                <button type="button" className="agent-activity__button agent-activity__button--danger" onClick={() => { void cancelLocalAgentWrite(selected.id); }}>Cancel</button>
              )}
            </div>
            <details className="agent-activity__prompt">
              <summary>Prompt sent</summary>
              <pre>{selected.prompt}</pre>
            </details>
            <div
              className="agent-activity__log"
              ref={logRef}
              onScroll={(event) => {
                const el = event.currentTarget;
                followRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
              }}
            >
              {selected.items.length === 0 && (
                <div className="agent-activity__placeholder">
                  {selected.status === 'queued' ? 'Waiting for one of the two agent slots…' : isTurnActive(selected) ? 'Starting the agent…' : 'The agent sent no output.'}
                </div>
              )}
              {selected.items.map((item, index) => (
                <ActivityItem key={index} item={item} last={index === selected.items.length - 1} active={isTurnActive(selected)} />
              ))}
              {selected.error && <div className={`agent-activity__error ${selected.status === 'cancelled' ? 'agent-activity__error--muted' : ''}`}>{selected.error}</div>}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
};

export default AgentActivityWindow;
