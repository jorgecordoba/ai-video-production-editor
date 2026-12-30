type Place = 'agents' | 'connect' | 'local-ai';

const PLACES: ReadonlyArray<[Place, string, string]> = [
    ['agents', 'Inside this app', 'Talk to Claude Code or Codex in the Assistant panel. It edits this project for you.'],
    ['connect', 'From Claude or Codex', 'Talk in your terminal or Claude Desktop, and watch the changes appear here.'],
    ['local-ai', 'Text steps only', 'In Local AI: Claude, Codex or a model on this computer writes the script and the prompts. No images or video.'],
];

/** Claude and Codex are in three places of the app: which is which (#239). */
export const AgentPlaces = ({ now, onGo, hasLocalAi }: { now: Place; onGo: (place: Place) => void; hasLocalAi: boolean }) => (
    <div className="agent-places" role="group" aria-label="Where you use Claude and Codex">
        {PLACES.map(([place, name, text]) => {
            const about = <><strong>{name}</strong><span>{text}</span></>;
            // Where the sidebar has Local AI, these windows have no page of it to go to.
            return place === 'local-ai' && !hasLocalAi
                ? <div key={place} className="agent-places__card agent-places__card--text">{about}</div>
                : <button key={place} type="button" className="agent-places__card" aria-current={place === now ? 'true' : undefined} onClick={() => onGo(place)}>{about}</button>;
        })}
    </div>
);
