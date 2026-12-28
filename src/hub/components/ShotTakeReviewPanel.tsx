import type { ShotPrompt, ShotVideoReview } from '../../types';
import React from 'react';
import { shotTakes, VIDEO_REVIEW_DIMENSION_LABELS, VIDEO_REVIEW_DIMENSIONS, videoReviewFor } from '../../utils/videoReview';

/** Compact shot tile for the Storyboard / Filming boards. Details live in the inspector beside the grid. */
export const TAKE_VERDICT_CHIP: Record<ShotVideoReview['verdict'], string> = { keep: 'pk-chip--ok', usable: 'pk-chip--warn', reshoot: 'pk-chip--danger' };

/** Filming inspector: Gemini's review of the selected take, the better take if one exists, details on demand. */
export const ShotTakeReviewPanel: React.FC<{
    shot: ShotPrompt;
    running: boolean;
    onReview: (options: { compareVersions: boolean; force: boolean }) => void;
    onUseTake: (videoUrl: string) => void;
    onApplyFix: (fix: string) => void;
}> = ({ shot, running, onReview, onUseTake, onApplyFix }) => {
    const takes = shotTakes(shot);
    if (!takes.length) return null;
    const current = videoReviewFor(shot, shot.videoUrl);
    const comparison = shot.videoTakeComparison && takes.includes(shot.videoTakeComparison.bestVideoUrl) ? shot.videoTakeComparison : null;
    const version = (url: string) => takes.indexOf(url) + 1;
    const betterTake = comparison && comparison.bestVideoUrl !== shot.videoUrl ? comparison.bestVideoUrl : null;
    const compare = takes.length > 1;
    const reviewedTakes = takes.filter((url) => videoReviewFor(shot, url));
    const actionLabel = running ? 'Watching…' : compare ? `Compare ${Math.min(takes.length, 6)} takes` : current ? 'Review again' : 'Review take';
    return (
        <section className="take-review" aria-label="Take review">
            <div className="take-review__head">
                <span className="take-review__title">Take review</span>
                {current && <span className={`pk-chip ${TAKE_VERDICT_CHIP[current.verdict]}`} title={`Gemini: ${current.verdict}`}><strong>{current.score.toFixed(1)}</strong>/10</span>}
                <button type="button" className="app-button app-secondary take-review__action" disabled={running} onClick={() => onReview({ compareVersions: compare, force: !compare && Boolean(current) })}>
                    {actionLabel}
                </button>
            </div>
            {!current && !comparison && !running && <p className="take-review__hint">Gemini watches the take with sound: image and animation quality, background extras, lip sync, artifacts.</p>}
            {current?.summary && <p className="take-review__summary">{current.summary}</p>}
            {current?.frozenBackground && <p className="take-review__flag">Background extras stand still.</p>}
            {betterTake && (
                <div className="take-review__better">
                    <span><strong>v{version(betterTake)}</strong> is the better take. {comparison?.reason}</span>
                    <button type="button" className="app-button app-secondary" onClick={() => onUseTake(betterTake)}>Use v{version(betterTake)}</button>
                </div>
            )}
            {(current || comparison) && (
                <details className="take-review__details">
                    <summary>Details</summary>
                    {current && (
                        <dl className="take-review__scores">
                            {VIDEO_REVIEW_DIMENSIONS.map((key) => {
                                const value = current.scores[key];
                                return (
                                    <div key={key} className="take-review__score-row">
                                        <dt>{VIDEO_REVIEW_DIMENSION_LABELS[key]}</dt>
                                        <dd>
                                            <span className="take-review__bar" aria-hidden="true"><span style={{ width: `${(value ?? 0) * 10}%` }} /></span>
                                            <span>{value === null ? '—' : value.toFixed(1)}</span>
                                        </dd>
                                    </div>
                                );
                            })}
                        </dl>
                    )}
                    {current && current.issues.length > 0 && (
                        <ul className="take-review__issues">
                            {current.issues.map((issue, index) => (
                                <li key={index} className={`take-review__issue take-review__issue--${issue.severity}`}>
                                    {issue.timestamp && <span className="take-review__time">{issue.timestamp}</span>}
                                    <span>{issue.message}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                    {current?.dialogueHeard && <p className="take-review__note"><span>Heard</span> “{current.dialogueHeard}”</p>}
                    {current?.promptFix && (
                        <div className="take-review__fix">
                            <p className="take-review__note"><span>Prompt fix</span> {current.promptFix}</p>
                            <button type="button" className="app-button app-secondary" onClick={() => onApplyFix(current.promptFix!)}>Add to motion prompt</button>
                        </div>
                    )}
                    {reviewedTakes.length > 1 && (
                        <ol className="take-review__takes">
                            {(comparison?.ranking.length ? comparison.ranking.map((entry) => entry.videoUrl) : reviewedTakes).filter((url) => takes.includes(url)).map((url) => {
                                const review = videoReviewFor(shot, url);
                                const reason = comparison?.ranking.find((entry) => entry.videoUrl === url)?.reason || review?.summary;
                                return (
                                    <li key={url} className={url === shot.videoUrl ? 'is-selected' : ''}>
                                        <button type="button" className="take-review__take" onClick={() => onUseTake(url)} title="Select this take">
                                            <strong>v{version(url)}</strong>
                                            {review && <span className={`pk-chip ${TAKE_VERDICT_CHIP[review.verdict]}`}>{review.score.toFixed(1)}</span>}
                                            {url === comparison?.bestVideoUrl && <span className="pk-chip pk-chip--accent">Best</span>}
                                            <small>{reason}</small>
                                        </button>
                                    </li>
                                );
                            })}
                        </ol>
                    )}
                    <p className="take-review__meta">{[current?.model || comparison?.model, current ? new Date(current.reviewedAt).toLocaleString() : null].filter(Boolean).join(' · ')}</p>
                </details>
            )}
        </section>
    );
};
