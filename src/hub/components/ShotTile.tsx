import type { ShotPrompt } from '../../types';
import React from 'react';
import { videoReviewFor } from '../../utils/videoReview';
import { FilmIcon } from '../../components/icons';
import { TAKE_VERDICT_CHIP } from './ShotTakeReviewPanel.tsx';

/** What is said in a shot, for its card. */
export const spokenIn = (shot: ShotPrompt) => (shot.scriptPassages || []).filter((passage) => passage.speaker).map((passage) => `${passage.speaker}: “${passage.text}”`).join(' ') || (shot.voiceoverText ? `“${shot.voiceoverText}”` : '');

/** Renders again only when its own shot (or what is said about it) changes, not with every edit of its siblings. */
export const ShotTile = React.memo(function ShotTile({ shot, label, active, mode, onSelect, aspect = '16 / 9', selected = false, outOfSync: syncNote }: {
    shot: ShotPrompt;
    label: string;
    active: boolean;
    mode: 'storyboard' | 'filming';
    /** Receives the click, so Ctrl/⌘ and Shift can build a multi-selection. */
    onSelect: (shot: ShotPrompt, event: React.MouseEvent<HTMLButtonElement>) => void;
    /** CSS aspect-ratio of the frame, e.g. "9 / 16". */
    aspect?: string;
    /** Part of the multi-selection (merge). */
    selected?: boolean;
    /** The script and this shot differ (#47). */
    outOfSync?: string;
}) {
    const image = shot.imageUrl || shot.startFrameUrl || shot.sketchUrl || null;
    const busy = mode === 'filming'
        ? Boolean(shot.isFilming)
        : Boolean(shot.isGenerating || shot.isEditing || shot.isSketching || shot.isAngleGenerating);
    const hasVideo = Boolean(shot.videoUrl);
    const takeReview = videoReviewFor(shot, shot.videoUrl);
    const critique = shot.cinematographyCritique;
    const score = critique ? Math.round(((critique.lightingScore + critique.compositionScore) / 2) * 10) : null;
    return (
        <button type="button" className={`shot-tile ${active ? 'shot-tile--active' : ''} ${selected ? 'shot-tile--selected' : ''}`} onClick={(event) => onSelect(shot, event)} aria-pressed={active} data-selected={selected || undefined} title={shot.description || shot.prompt}>
            <span className="shot-tile__thumb" style={{ aspectRatio: aspect }}>
                {mode === 'filming' && hasVideo ? (
                    <video src={shot.videoUrl} muted playsInline preload="metadata" />
                ) : image ? (
                    <img loading="lazy" decoding="async" src={image} alt="" draggable={false} />
                ) : (
                    <span className="shot-tile__placeholder"><FilmIcon className="w-5 h-5" /></span>
                )}
                {busy && <span className="fx-tile__shimmer" />}
                <span className="shot-tile__label">{label}</span>
                {selected && <span className="shot-tile__check" aria-label="Selected">✓</span>}
                <span className="shot-tile__status">
                    {busy && <span className="pk-chip pk-chip--accent">{mode === 'filming' ? 'Filming…' : 'Generating…'}</span>}
                    {!busy && hasVideo && (takeReview
                        ? <span className={`pk-chip ${TAKE_VERDICT_CHIP[takeReview.verdict]}`} title="Take review (Gemini)">{takeReview.score.toFixed(1)}</span>
                        : <span className="pk-chip pk-chip--ok">Video</span>)}
                    {!busy && !hasVideo && image && mode === 'filming' && <span className="pk-chip">Frame ready</span>}
                    {!busy && !hasVideo && !image && mode === 'filming' && <span className="pk-chip pk-chip--warn">No frame</span>}
                    {!busy && mode === 'storyboard' && score !== null && <span className="pk-chip" title="Cinematography score">{score}%</span>}
                    {syncNote && <span className="pk-chip pk-chip--warn" data-testid="shot-out-of-sync" title="The script of this shot changed. Review it in Storyboard with Sync with script.">{syncNote}</span>}
                    {shot.burstFrame && <span className="pk-chip pk-chip--accent" title="Burst Frame: Filming uses the 20-shot burst prompt (5 s, no audio)">Burst</span>}
                </span>
            </span>
            <span className="shot-tile__text">
                <strong>{shot.description || shot.prompt || 'Shot'}</strong>
                {spokenIn(shot) && <small>{spokenIn(shot)}</small>}
            </span>
        </button>
    );
});
