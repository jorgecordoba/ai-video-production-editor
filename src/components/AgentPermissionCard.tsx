import React, { useEffect, useRef, useState } from 'react';
import { describePermission, type PermissionRequest } from '../utils/agentPermission.ts';
import { showable } from '../utils/showable.ts';

/** A click meant for what was there before must not allow a request that has just appeared (as in BackendQuestions). */
const SETTLE_MS = 500;
const LABEL = 'pk-body font-semibold [overflow-wrap:anywhere]';
const isNo = (kind: string) => kind.startsWith('reject');

/** One request of a local agent, with all that it would do. Key it by its requestId, so that each one starts anew. */
export const AgentPermissionCard: React.FC<{ request: PermissionRequest; agentName: string; waiting: number; onAnswer: (optionId: string) => void }> = ({ request, agentName, waiting, onAnswer }) => {
  const { title, parts } = describePermission(request.toolCall);
  // The keyboard meets the no first.
  const options = [...request.options].sort((one, other) => Number(isNo(other.kind)) - Number(isNo(one.kind)));
  const [isSettled, setIsSettled] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    card.current?.scrollIntoView({ block: 'nearest' });
    const timer = setTimeout(() => setIsSettled(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div ref={card} className="pk-card pk-card--accent mb-3" role="region" aria-label={`${agentName} asks for permission`} data-testid="agent-permission">
      <div className="pk-card__head" role="status">
        <span className="pk-card__title">{agentName} asks for permission</span>
        {waiting > 0 && <span className="pk-body flex-shrink-0">{waiting} more waiting</span>}
      </div>
      <div className="min-w-0">
        <p className={LABEL}>What the agent calls it</p>
        <p className="pk-body max-h-32 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere]">{title}</p>
      </div>
      {parts.map(({ label, text }, index) => (
        <div key={index} className="min-w-0">
          <p className={LABEL}>{label}</p>
          <pre tabIndex={0} aria-label={label} className="pk-body mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap rounded border border-[var(--edit-hairline-strong)] px-2 py-1.5 font-mono [overflow-wrap:anywhere]" data-testid="agent-permission.part">{text}</pre>
        </div>
      ))}
      {!parts.length && <p className="pk-body font-semibold">The agent gives no more details of what it would do. If you are not sure, do not allow it.</p>}
      <div className="pk-actions">
        {options.map(({ optionId, name, kind }) => (
          <button key={optionId} type="button" className="edit-text-btn edit-text-btn--outline" disabled={!isSettled && !isNo(kind)} onClick={() => onAnswer(optionId)}>{showable(name)}</button>
        ))}
      </div>
    </div>
  );
};
