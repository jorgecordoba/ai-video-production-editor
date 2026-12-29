import type { ProductionPhase } from '../types.ts';
import { getProductionFormat, PRODUCTION_FORMATS } from '../../data/productionFormats';
import { hub, setActivePhase, setMoreStepsOpen } from '../state.ts';
import { projectStore, setStoryBible } from '../../project/session.ts';
import { PHASE_DESCRIPTIONS } from '../phases.ts';
import { observer } from '../../state/observer.ts';
import { getProjectName } from '../../app/access.ts';
import { getMoreStepsOpen, getNextPhase, getNextReadinessItem, getPhaseDone, getProgressPercent, getQuickstartStatus, getReadinessItems } from '../progress.ts';
import { getActiveToolParent, getAllowedPhaseIds, getOptionalPhases, getPhases } from '../phase.ts';
import { getRemovedScenes, getShotsOutOfSync, getSyncByScene } from '../scriptSync.ts';

export const HubNav = observer(function HubNav() {
    const { activePhase } = hub.get();
    const { storyBible } = projectStore.get();
    const projectLabel = getProjectName();
    const allowedPhaseIds = getAllowedPhaseIds();
    const quickstartStatus = getQuickstartStatus();
    const progressPercent = getProgressPercent();
    const phases = getPhases();
    const optionalPhases = getOptionalPhases();
    const moreStepsOpen = getMoreStepsOpen();
    const activeToolParent = getActiveToolParent();
    const phaseDone = getPhaseDone();
    const syncByScene = getSyncByScene();
    const removedScenes = getRemovedScenes();
    const shotsOutOfSync = getShotsOutOfSync();
    const nextReadinessItem = getNextReadinessItem();
    const nextPhase = getNextPhase();
    const readinessItems = getReadinessItems();
    const step = (phase: (typeof phases)[number], number: number | null) => {
        const isActive = activePhase === phase.id || activeToolParent === phase.id;
        const isPast = Boolean(phaseDone[phase.id]);
        const emphasised = getProductionFormat(storyBible.productionFormat).emphasisPhases.includes(phase.id);
        return (
            <li key={phase.id}>
                <button
                    type="button"
                    onClick={() => setActivePhase(phase.id as ProductionPhase)}
                    data-studio-action={`project-phase:${phase.id}`}
                    className={`project-hub__phase ${isActive ? 'project-hub__phase--active' : ''} ${isPast && !isActive ? 'project-hub__phase--done' : ''}`}
                    title={PHASE_DESCRIPTIONS[phase.id]}
                >
                    <span className={`project-hub__phase-step ${number === null ? 'project-hub__phase-step--optional' : ''}`}>{isPast && !isActive ? '✓' : number}</span>
                    <phase.icon className="project-hub__phase-icon" />
                    <span className="project-hub__phase-text">
                        <span className="project-hub__phase-label">{phase.label}</span>
                        <span className="project-hub__phase-hint">{PHASE_DESCRIPTIONS[phase.id]}</span>
                    </span>
                    {((phase.id === 'storyboard' && (syncByScene.size > 0 || removedScenes.length > 0)) || (phase.id === 'filming' && shotsOutOfSync.size > 0)) ? (
                        <span className="sync-dot" data-testid={`phase-out-of-sync-${phase.id}`} title={phase.id === 'filming' ? `The script of ${shotsOutOfSync.size} shot${shotsOutOfSync.size === 1 ? '' : 's'} changed` : 'Shots and script differ: review them in Storyboard'} />
                    ) : emphasised && <span className="project-hub__phase-dot" title="Key phase for this format" />}
                </button>
            </li>
        );
    };
    return (
        <aside className="project-hub__nav" aria-label="Project navigation">
            <div className="project-hub__nav-head">
                <div className="project-hub-kicker">Project</div>
                <h2 className="project-hub__title">{projectLabel}</h2>
                {allowedPhaseIds.includes('library') && (
                    <button type="button" className="project-hub__switch" onClick={() => setActivePhase('library')} aria-pressed={activePhase === 'library'}>Switch project ›</button>
                )}
                <div className="project-hub__progress" title={`${quickstartStatus.completedCount} of ${quickstartStatus.totalCount} setup steps done`}>
                    <span style={{ width: `${progressPercent}%` }} />
                </div>
                <div className="project-hub__progress-label">{progressPercent}% ready · {quickstartStatus.completedCount}/{quickstartStatus.totalCount} steps</div>
            </div>

            <label className="project-hub__format">
                <span className="project-hub-kicker">Format</span>
                <select
                    className="app-select app-select--compact"
                    value={storyBible.productionFormat || 'feature'}
                    onChange={(event) => {
                        const nextId = event.target.value as typeof PRODUCTION_FORMATS[number]['id'];
                        setStoryBible((prev) => ({ ...prev, productionFormat: nextId }));
                    }}
                >
                    {PRODUCTION_FORMATS.map((format) => (
                        <option key={format.id} value={format.id}>{format.label}</option>
                    ))}
                </select>
                <span className="project-hub__format-hint">{getProductionFormat(storyBible.productionFormat).tagline} — {getProductionFormat(storyBible.productionFormat).description}</span>
            </label>

            <ol className="project-hub__phases" role="list">
                {phases.map((phase, index) => step(phase, index + 1))}
                {optionalPhases.length > 0 && (
                    <li>
                        <button type="button" className="project-hub__more" onClick={() => setMoreStepsOpen(!moreStepsOpen)} aria-expanded={moreStepsOpen} data-testid="more-steps">
                            <span aria-hidden="true">{moreStepsOpen ? '▾' : '▸'}</span> More steps {!moreStepsOpen && <small>{optionalPhases.map(({ label }) => label).join(', ')}</small>}
                        </button>
                    </li>
                )}
                {/* The open one is always in the list. */}
                {optionalPhases.filter((phase) => moreStepsOpen || phase.id === activePhase).map((phase) => step(phase, null))}
            </ol>

            <div className={`project-hub__next ${nextReadinessItem ? 'project-hub__next--attention' : 'project-hub__next--ready'}`}>
                <div className="project-hub-kicker">{nextReadinessItem ? 'Next step' : 'Ready to produce'}</div>
                <div className="project-hub__next-title" data-lead={nextReadinessItem ? 'Next step: ' : ''}>{nextReadinessItem ? nextReadinessItem.label : 'Foundation is ready'}</div>
                <p className="project-hub__next-text">
                    {nextReadinessItem
                        ? nextReadinessItem.detail
                        : nextPhase
                            ? `Continue with ${nextPhase.label}.`
                            : 'Review the final pass or export when the cut is ready.'}
                </p>
                <div className="project-hub__next-actions">
                    {nextReadinessItem?.onAction && (
                        <button type="button" className="app-button app-primary text-xs" onClick={nextReadinessItem.onAction}>
                            {nextReadinessItem.actionLabel}
                        </button>
                    )}
                    {/* The step after this one is in the head of the page; here only when nothing is missing (#222). */}
                    {nextPhase && !nextReadinessItem && (
                        <button type="button" className="app-button app-tertiary text-xs" onClick={() => setActivePhase(nextPhase.id)}>
                            Open {nextPhase.label}
                        </button>
                    )}
                </div>
            </div>

            <details className="project-hub__checklist">
                <summary>Setup checklist · {readinessItems.filter((item) => item.complete).length}/{readinessItems.length}</summary>
                <ul role="list">
                    {readinessItems.map((item) => (
                        <li key={item.id}>
                            <button type="button" className={`project-hub__check ${item.complete ? 'project-hub__check--done' : ''}`} onClick={item.onAction} disabled={!item.onAction}>
                                <span className="project-hub__check-state">{item.complete ? '✓' : '○'}</span>
                                <span className="project-hub__check-text">
                                    <span>{item.label}</span>
                                    <small>{item.complete ? 'Ready' : item.detail}</small>
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            </details>

            {getProductionFormat(storyBible.productionFormat).tips.length > 0 && (
                <details className="project-hub__tips">
                    <summary>Tips for {getProductionFormat(storyBible.productionFormat).label}</summary>
                    <ul>
                        {getProductionFormat(storyBible.productionFormat).tips.map((tip) => <li key={tip}>{tip}</li>)}
                    </ul>
                </details>
            )}

        </aside>
    );
});
