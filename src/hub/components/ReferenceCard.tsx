import { DraftInput, DraftTextarea } from './DraftField.tsx';
import type { ReferenceItem } from '../../types';
import React from 'react';
import { useRef, useState } from 'react';
import { BoxIcon, LandscapeIcon, MagicWandIcon, UserCircleIcon } from '../../components/icons';
import { isLikelyChildReference } from '../../utils/characterAge';
import PromptPreview from '../../components/PromptPreview';
import { getReferenceAngleMeta } from '../prompts/presets.ts';
import { composeReferencePrompt, resolveBaseReferenceMode } from '../prompts/references.ts';
import { CameraAngleControl } from './CameraAngleControl.tsx';

export const ReferenceCard: React.FC<{
    reference: ReferenceItem;
    onUpdate: (id: string, updates: Partial<ReferenceItem>) => void;
    onGenerateDetails: (id: string) => void;
    onRegenerateImage: (id: string) => void;
    onUpload: (id: string, file: File) => void;
    onImportFromLibrary: (id: string) => void;
    onRemove: (id: string) => void;
    onViewFull: (url: string, title?: string) => void;
    onRelight?: (id: string) => void;
    extraContent?: React.ReactNode;
    showCameraControls?: boolean;
    detailsContent?: React.ReactNode;
    /** CSS aspect-ratio for the media box; defaults to the classic 3:4 portrait card. */
    aspect?: string;
    detailsLabel?: string;
    defaultExpanded?: boolean;
    showAngleStrip?: boolean;
    onOpenSheet?: (id: string) => void;
    /** Image model the card will generate with; enables the "Prompt for …" preview. */
    previewModelId?: string;
}> = ({ reference, onUpdate, onGenerateDetails, previewModelId, onRegenerateImage, onUpload, onImportFromLibrary, onRemove, onViewFull, onRelight, extraContent, showCameraControls, detailsContent, detailsLabel, defaultExpanded, showAngleStrip, onOpenSheet ,
    aspect,
}) => {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const angleMeta = getReferenceAngleMeta(reference);
    const multiAngleUrls = angleMeta.map((meta) => meta.url).filter(Boolean);
    const hasMultiAngle = multiAngleUrls.length > 0;
    const visibleAngles = multiAngleUrls.slice(0, 4);
    const extraAngles = Math.max(multiAngleUrls.length - visibleAngles.length, 0);
    const [detailsOpen, setDetailsOpen] = useState(!!defaultExpanded);
    const imageVersions = (reference.imageVersions || []).filter(Boolean);
    if (reference.imageUrl && !imageVersions.includes(reference.imageUrl)) {
        imageVersions.push(reference.imageUrl);
    }
    const selectedVersionIndex = imageVersions.length > 0
        ? Math.min(reference.selectedVersionIndex ?? (imageVersions.length - 1), imageVersions.length - 1)
        : 0;

    const handleUploadClick = () => fileInputRef.current?.click();
    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files?.[0]) onUpload(reference.id, e.target.files[0]);
    };

    const getIcon = () => {
        switch (reference.type) {
            case 'character': return <UserCircleIcon className="w-12 h-12 opacity-20 mb-2" />;
            case 'environment': return <LandscapeIcon className="w-12 h-12 opacity-20 mb-2" />;
            case 'product': return <BoxIcon className="w-12 h-12 opacity-20 mb-2" />;
            case 'prop': return <BoxIcon className="w-12 h-12 opacity-20 mb-2" />;
            default: return <UserCircleIcon className="w-12 h-12 opacity-20 mb-2" />;
        }
    };

    const hasImage = Boolean(reference.imageUrl);
    const versionCount = imageVersions.length;
    const goToVersion = (index: number) => {
        const next = Math.max(0, Math.min(versionCount - 1, index));
        onUpdate(reference.id, { selectedVersionIndex: next, imageUrl: imageVersions[next] });
    };
    const resolvedBaseMode = reference.type === 'character' ? resolveBaseReferenceMode(reference) : null;
    const closeMenu = (event: React.MouseEvent) => {
        (event.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open');
    };

    return (
        <div className="ref-card">
            <input type="file" ref={fileInputRef} onChange={handleFileChange} className="hidden" accept="image/*" />

            <div className="ref-card__media" style={{ aspectRatio: aspect || '3 / 4' }}>
                {hasMultiAngle ? (
                    <div className="grid grid-cols-2 grid-rows-2 w-full h-full">
                        {visibleAngles.map((url, index) => {
                            const isSelected = url === reference.imageUrl;
                            return (
                                <button
                                    key={`${reference.id}-angle-${index}`}
                                    type="button"
                                    onClick={() => onUpdate(reference.id, { imageUrl: url })}
                                    onDoubleClick={() => onViewFull(url, `${reference.name || 'Reference'} angle ${index + 1}`)}
                                    className="relative overflow-hidden focus:outline-none"
                                    title="Set as primary angle"
                                >
                                    <img src={url} className="w-full h-full object-cover" alt={`${reference.name} angle ${index + 1}`} />
                                    {isSelected && <div className="absolute inset-0 ring-2 ring-inset" style={{ boxShadow: 'inset 0 0 0 2px var(--app-accent)' }}></div>}
                                    {index === visibleAngles.length - 1 && extraAngles > 0 && (
                                        <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-white text-xs font-bold">+{extraAngles}</div>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                ) : hasImage ? (
                    <img
                        src={reference.imageUrl!}
                        className="w-full h-full object-cover cursor-zoom-in"
                        alt={reference.name}
                        onDoubleClick={() => onViewFull(reference.imageUrl!, reference.name)}
                        title="Double-click for full view"
                    />
                ) : (
                    <div className="ref-card__empty">
                        {getIcon()}
                        <span className="pk-label">{reference.type}</span>
                    </div>
                )}

                {reference.isGenerating && (
                    <div className="ref-card__busy">
                        <span className="pk-spinner" />
                        <span>Generating…</span>
                    </div>
                )}

                {hasMultiAngle && <span className="fx-tile__badge fx-tile__badge--left">Multi-angle</span>}
                {reference.generatedBy && !hasMultiAngle && <span className="fx-tile__badge fx-tile__badge--left" title="Generated with">{reference.generatedBy}</span>}

                {versionCount > 1 && (
                    <div className="ref-card__versions" onDoubleClick={(event) => event.stopPropagation()}>
                        <button type="button" onClick={() => goToVersion(selectedVersionIndex - 1)} disabled={selectedVersionIndex === 0} aria-label="Previous version">‹</button>
                        <span className="pk-mono">{selectedVersionIndex + 1}/{versionCount}</span>
                        <button type="button" onClick={() => goToVersion(selectedVersionIndex + 1)} disabled={selectedVersionIndex >= versionCount - 1} aria-label="Next version">›</button>
                    </div>
                )}
            </div>

            <div className="ref-card__body">
                <DraftInput
                    type="text"
                    value={reference.name}
                    onCommit={(text) => onUpdate(reference.id, { name: text })}
                    className="ref-card__name"
                    placeholder="Name"
                    aria-label="Reference name"
                />
                <DraftTextarea
                    value={reference.description}
                    onCommit={(text) => onUpdate(reference.id, { description: text })}
                    placeholder="Brief description…"
                    rows={2}
                    className="ref-card__desc"
                    aria-label="Reference description"
                />

                {resolvedBaseMode && (
                    <div className="ref-card__base" title="What the base reference wears: a neutral base layer in T-pose, or the first outfit. Auto picks Outfit for creatures, uniforms, armour and children.">
                        <span className="pk-label">Base wardrobe{(reference.baseReferenceMode || 'auto') === 'auto' ? ` · auto → ${resolvedBaseMode}` : ''}</span>
                        <div className="pk-seg" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                            {([['auto', 'Auto'], ['neutral', 'Neutral'], ['outfit', 'Outfit']] as const).map(([mode, label]) => (
                                <button key={mode} type="button" disabled={mode === 'neutral' && isLikelyChildReference(reference)} title={mode === 'neutral' && isLikelyChildReference(reference) ? 'Not for characters under 18' : undefined} aria-pressed={(reference.baseReferenceMode || 'auto') === mode} onClick={() => onUpdate(reference.id, { baseReferenceMode: mode })}>{label}</button>
                            ))}
                        </div>
                    </div>
                )}

                <div className="ref-card__actions">
                    <button type="button" className="edit-text-btn edit-text-btn--primary grow" onClick={() => onRegenerateImage(reference.id)} disabled={reference.isGenerating}>
                        <MagicWandIcon className="w-3.5 h-3.5" />
                        {hasImage ? 'Generate again' : 'Generate'}
                    </button>
                    <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={handleUploadClick} title="Upload an image">Upload</button>
                    <details className="ref-card__menu">
                        <summary className="edit-icon-btn" aria-label="More actions" title="More">⋯</summary>
                        <div className="app-menu ref-card__menu-panel" role="menu">
                            <div className="app-menu__section app-menu__section--list">
                                <button type="button" className="app-menu-item" onClick={(e) => { closeMenu(e); onGenerateDetails(reference.id); }}>Write prompt with AI</button>
                                <button type="button" className="app-menu-item" onClick={(e) => { closeMenu(e); onImportFromLibrary(reference.id); }}>Pick from library…</button>
                                {hasImage && <button type="button" className="app-menu-item" onClick={(e) => { closeMenu(e); onViewFull(reference.imageUrl!, reference.name); }}>Full view</button>}
                                {hasImage && <a className="app-menu-item" href={reference.imageUrl!} download onClick={closeMenu}>Download</a>}
                                {hasImage && onRelight && <button type="button" className="app-menu-item" onClick={(e) => { closeMenu(e); onRelight(reference.id); }}>Relight…</button>}
                                {onOpenSheet && <button type="button" className="app-menu-item" onClick={(e) => { closeMenu(e); onOpenSheet(reference.id); }}>Open sheet</button>}
                            </div>
                            <div className="app-menu__section app-menu__section--list">
                                <button type="button" className="app-menu-item app-menu-item--danger" onClick={(e) => { closeMenu(e); if (window.confirm(`Remove "${reference.name || 'this reference'}"? The shots that use it keep their pictures. Undo brings it back.`)) onRemove(reference.id); }}>Remove reference</button>
                            </div>
                        </div>
                    </details>
                </div>

                {previewModelId && (
                    <PromptPreview modelId={previewModelId} prompt={composeReferencePrompt(reference)} kind="image" hasReferences={Boolean(reference.imageUrl)} />
                )}

                {detailsContent && (
                    <details className="pk-details" open={detailsOpen} onToggle={(event) => setDetailsOpen((event.currentTarget as HTMLDetailsElement).open)}>
                        <summary>{detailsLabel || 'Details'}</summary>
                        <div className="pk-details__body">
                            {showAngleStrip && hasMultiAngle && (
                                <div className="space-y-1">
                                    <div className="pk-label">Angle library</div>
                                    <div className="flex gap-2 overflow-x-auto custom-scrollbar pb-1">
                                        {multiAngleUrls.map((url, index) => {
                                            const isSelected = url === reference.imageUrl;
                                            return (
                                                <button
                                                    key={`${reference.id}-angle-strip-${index}`}
                                                    type="button"
                                                    onClick={() => onUpdate(reference.id, { imageUrl: url })}
                                                    className="w-16 h-16 rounded-md overflow-hidden flex-shrink-0"
                                                    style={{ boxShadow: isSelected ? '0 0 0 2px var(--app-accent)' : 'inset 0 0 0 1px var(--edit-hairline-strong)' }}
                                                    title="Set as primary angle"
                                                >
                                                    <img src={url} alt={`${reference.name} angle ${index + 1}`} className="w-full h-full object-cover" />
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                            {detailsContent}
                        </div>
                    </details>
                )}
                {showCameraControls && !detailsContent && (
                    <div className="pt-2" style={{ borderTop: '1px solid var(--edit-hairline)' }}>
                        <CameraAngleControl
                            yaw={reference.cameraYaw}
                            pitch={reference.cameraPitch}
                            onChange={(next) => onUpdate(reference.id, next)}
                        />
                    </div>
                )}
                {extraContent && (
                    <div className="pt-2" style={{ borderTop: '1px solid var(--edit-hairline)' }}>
                        {extraContent}
                    </div>
                )}
            </div>
        </div>
    );
};
