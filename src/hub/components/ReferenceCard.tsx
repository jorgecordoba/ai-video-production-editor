import { CardMenu } from './CardMenu.tsx';
import { DraftInput, DraftTextarea } from './DraftField.tsx';
import type { ReferenceItem } from '../../types';
import React from 'react';
import { useRef, useState } from 'react';
import { BoxIcon, LandscapeIcon, MagicWandIcon, UserCircleIcon } from '../../components/icons';
import { imageDownload } from '../../utils/imageLink.ts';
import { UsesSetting } from './UsesSetting.tsx';
import { PromptField, PromptWritingStatus } from './PromptField.tsx';
import { getReferenceAngleMeta } from '../prompts/presets.ts';
import { HistoryButton } from './HistoryButton.tsx';
import { CameraAngleControl } from './CameraAngleControl.tsx';
import { setFullResView } from '../state.ts';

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
    /** CSS aspect-ratio for the media box; defaults to the classic 3:4 portrait card. */
    aspect?: string;
    /** The tab Angles: its angles in place of the main image (#231). */
    showAngles?: boolean;
    onOpenSheet?: (id: string) => void;
    /** The text Generate sends for it. */
    compose: (reference: ReferenceItem) => string;
}> = ({ reference, onUpdate, onGenerateDetails, onRegenerateImage, onUpload, onImportFromLibrary, onRemove, onViewFull, onRelight, extraContent, showCameraControls, showAngles, onOpenSheet,
    aspect, compose,
}) => {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const angleMeta = getReferenceAngleMeta(reference);
    const multiAngleUrls = angleMeta.map((meta) => meta.url).filter(Boolean);
    const hasMultiAngle = multiAngleUrls.length > 0;
    const showsAngles = Boolean(showAngles) && hasMultiAngle;
    const visibleAngles = multiAngleUrls.slice(0, 4);
    const extraAngles = Math.max(multiAngleUrls.length - visibleAngles.length, 0);
    const [promptOpen, setPromptOpen] = useState(false);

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
    const closeMenu = (event: React.MouseEvent) => {
        (event.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open');
    };

    return (
        <div className="ref-card">
            <input type="file" ref={fileInputRef} onChange={handleFileChange} className="hidden" accept="image/*" />

            <div className="ref-card__media" style={{ aspectRatio: aspect || '3 / 4' }}>
                {showsAngles ? (
                    <div className="grid grid-cols-2 grid-rows-2 w-full h-full">
                        {visibleAngles.map((url, index) => {
                            const isSelected = url === reference.imageUrl;
                            const label = angleMeta.find((meta) => meta.url === url)?.label || `Angle ${index + 1}`;
                            return (
                                <button
                                    key={`${reference.id}-angle-${index}`}
                                    type="button"
                                    onClick={() => setFullResView({ url, title: `${reference.name || 'Reference'} · ${label}`, referenceId: reference.id })}
                                    className="relative overflow-hidden"
                                    title={`${label}: see it, or make it the main image`}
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

                {showsAngles && <span className="fx-tile__badge fx-tile__badge--left">Multi-angle</span>}
                {reference.generatedBy && !showsAngles && <span className="fx-tile__badge fx-tile__badge--left" title="Generated with">{reference.generatedBy}</span>}

                <HistoryButton reference={reference} />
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

                <div className="ref-card__actions">
                    <button type="button" className="edit-text-btn edit-text-btn--primary grow" onClick={() => onRegenerateImage(reference.id)} disabled={reference.isGenerating}>
                        <MagicWandIcon className="w-3.5 h-3.5" />
                        {hasImage ? 'Generate again' : 'Generate'}
                    </button>
                    <button type="button" className="edit-text-btn edit-text-btn--outline" onClick={handleUploadClick} title="Upload an image">Upload</button>
                    <CardMenu>
                        <div className="app-menu__section app-menu__section--list">
                            <div className="setting-item"><button type="button" className="app-menu-item" onClick={(e) => { closeMenu(e); onGenerateDetails(reference.id); }}>Write prompt with AI</button><UsesSetting use={`prompt:${reference.id}`} /></div>
                            <button type="button" className="app-menu-item" onClick={(e) => { closeMenu(e); onImportFromLibrary(reference.id); }}>Pick from library…</button>
                            {hasImage && <button type="button" className="app-menu-item" onClick={(e) => { closeMenu(e); onViewFull(reference.imageUrl!, reference.name); }}>Full view</button>}
                            {imageDownload(reference.imageUrl) && <a className="app-menu-item" {...imageDownload(reference.imageUrl)} onClick={closeMenu}>Download</a>}
                            {hasImage && onRelight && <button type="button" className="app-menu-item" onClick={(e) => { closeMenu(e); onRelight(reference.id); }}>Relight…</button>}
                            {onOpenSheet && <button type="button" className="app-menu-item" onClick={(e) => { closeMenu(e); onOpenSheet(reference.id); }}>Open sheet</button>}
                        </div>
                        <div className="app-menu__section app-menu__section--list">
                            <button type="button" className="app-menu-item app-menu-item--danger" onClick={(e) => { closeMenu(e); if (window.confirm(`Remove "${reference.name || 'this reference'}"? The shots that use it keep their pictures. Undo brings it back.`)) onRemove(reference.id); }}>Remove reference</button>
                        </div>
                    </CardMenu>
                </div>

                {/* Without a prompt, Generate writes one first. */}
                {!promptOpen && !reference.prompt?.trim() && <div className="setting-under"><UsesSetting use={`prompt:${reference.id}`} /></div>}
                {!promptOpen && <PromptWritingStatus reference={reference} />}
                <details className="pk-details" open={promptOpen} onToggle={(event) => setPromptOpen(event.currentTarget.open)}>
                    <summary>Image prompt{reference.prompt?.trim() ? '' : ' · empty'}</summary>
                    <div className="pk-details__body">{promptOpen && <PromptField reference={reference} compose={compose} hideLabel />}</div>
                </details>

                {showCameraControls && (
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
