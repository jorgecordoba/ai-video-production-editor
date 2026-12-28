import type { ReferenceItem, ShotPrompt } from '../types';
import type { FilmingModelSettings } from '../utils/filmingShotSettings';
import { screenOrder } from '../utils/shotOrder';
import { referenceForImageUrl } from '../utils/shotContextComposer';
import { castNamesMatch, isOffCastCharacter, leadingName } from '../utils/shotCast';
import { getBase64FromUrl } from '../utils/helpers';
import { derived, rememberStart } from '../state/store.ts';
import { projectStore } from '../project/session.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { hub, setActiveKlingPanelShotId, setBuildingKlingPanelShotIds } from './state.ts';
import { handleError, pushUiStatus, setError } from './status.ts';
import { formatShotLabel } from './scenes.ts';
import { getLatestShotsRef } from './runwayTasks.ts';
import { getGlobalFilmingSettings } from './filmingSettings.ts';
import { alignShotToConcept, findRefByName, normalizeRefName } from './conceptMatch.ts';

export const KLING_MULTI_FRAME_SLOT_COUNT = 4;

export const getShotFrameGuideSourceUrl = (shot?: Pick<ShotPrompt, 'imageUrl' | 'startFrameUrl' | 'sketchUrl'> | null) => {
    if (!shot) return undefined;
    return shot.imageUrl || shot.startFrameUrl || shot.sketchUrl || undefined;
};

export const getKlingMultiFrameSourceShots = derived(() => {
    const { shotPrompts } = projectStore.get();
    return screenOrder(shotPrompts)
        .filter((shot) => Boolean(getShotFrameGuideSourceUrl(shot)));
});

export const getKlingMultiFrameSourceMap = derived(() => {
    const klingMultiFrameSourceShots = getKlingMultiFrameSourceShots();
    return new Map(klingMultiFrameSourceShots.map((shot) => [shot.shot, shot]));
});

export const normalizeKlingMultiFrameShotNumbers = (values?: Array<number | null>) => {
    return Array.from({ length: KLING_MULTI_FRAME_SLOT_COUNT }, (_, index) => {
        const value = values?.[index];
        return typeof value === 'number' && Number.isFinite(value) ? value : null;
    });
};

export const buildDefaultKlingMultiFrameShotNumbers = (shotNumber: number) => {
    const klingMultiFrameSourceShots = getKlingMultiFrameSourceShots();
    const available = klingMultiFrameSourceShots.map((shot) => shot.shot);
    const picks: number[] = [];
    const append = (value?: number | null) => {
        if (typeof value !== 'number' || !Number.isFinite(value)) return;
        if (!picks.includes(value)) picks.push(value);
    };

    if (available.length === 0) {
        return normalizeKlingMultiFrameShotNumbers();
    }

    const currentIndex = available.indexOf(shotNumber);
    if (currentIndex >= 0) {
        append(available[currentIndex]);
        for (let offset = 1; picks.length < KLING_MULTI_FRAME_SLOT_COUNT; offset += 1) {
            const forward = available[currentIndex + offset];
            const backward = available[currentIndex - offset];
            if (typeof forward === 'undefined' && typeof backward === 'undefined') break;
            append(forward);
            if (picks.length >= KLING_MULTI_FRAME_SLOT_COUNT) break;
            append(backward);
        }
    }

    available.forEach((value) => append(value));
    return Array.from({ length: KLING_MULTI_FRAME_SLOT_COUNT }, (_, index) => picks[index] ?? null);
};

export const updateShotKlingMultiFrameSlot = (shotNumber: number, slotIndex: number, selectedShotNumber: number | null) => {
    const setShotPrompts = getSessionWriters().setShotPrompts;
    setShotPrompts((prev) => prev.map((shot) => {
        if (shot.shot !== shotNumber) return shot;
        const nextSlots = normalizeKlingMultiFrameShotNumbers(shot.multiFrameShotNumbers);
        nextSlots[slotIndex] = selectedShotNumber;
        return {
            ...shot,
            multiFrameShotNumbers: nextSlots,
        };
    }));
};

export const handleOpenKlingMultiFramePanel = (shotNumber: number) => {
    const setShotPrompts = getSessionWriters().setShotPrompts;
    setShotPrompts((prev) => prev.map((shot) => {
        if (shot.shot !== shotNumber) return shot;
        const current = normalizeKlingMultiFrameShotNumbers(shot.multiFrameShotNumbers);
        const hasAny = current.some((value) => typeof value === 'number' && Number.isFinite(value));
        return hasAny
            ? shot
            : {
                ...shot,
                multiFrameShotNumbers: buildDefaultKlingMultiFrameShotNumbers(shotNumber),
            };
    }));
    setActiveKlingPanelShotId((prev) => prev === shotNumber ? null : shotNumber);
};

export const handleAutofillKlingMultiFramePanel = (shotNumber: number) => {
    const setShotPrompts = getSessionWriters().setShotPrompts;
    setShotPrompts((prev) => prev.map((shot) => (
        shot.shot === shotNumber
            ? {
                ...shot,
                multiFrameShotNumbers: buildDefaultKlingMultiFrameShotNumbers(shotNumber),
            }
            : shot
    )));
};

export const loadImageElementFromUrl = async (url: string): Promise<HTMLImageElement> => {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Could not load panel source image (${response.status}).`);
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);

    return new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
            URL.revokeObjectURL(objectUrl);
            resolve(image);
        };
        image.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Could not decode panel source image.'));
        };
        image.src = objectUrl;
    });
};

export const drawCoverImage = (
    ctx: CanvasRenderingContext2D,
    image: HTMLImageElement,
    x: number,
    y: number,
    width: number,
    height: number
) => {
    const scale = Math.max(width / image.width, height / image.height);
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;
    const drawX = x + (width - drawWidth) / 2;
    const drawY = y + (height - drawHeight) / 2;
    ctx.drawImage(image, drawX, drawY, drawWidth, drawHeight);
};

export const getKlingMultiFramePanelDimensions = () => {
    const { klingAspectRatio } = hub.get();
    switch (klingAspectRatio) {
        case '9:16':
            return { width: 1152, height: 2048 };
        case '1:1':
            return { width: 1600, height: 1600 };
        case '16:9':
        default:
            return { width: 2048, height: 1152 };
    }
};

export const handleBuildKlingMultiFramePanel = async (shotNumber: number) => {
    const { shotPrompts } = projectStore.get();
    const klingMultiFrameSourceMap = getKlingMultiFrameSourceMap();
    const latestShotsRef = getLatestShotsRef();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const asStarted = rememberStart();
    const shot = shotPrompts.find((entry) => entry.shot === shotNumber);
    if (!shot) return;

    const selectedShotNumbers = normalizeKlingMultiFrameShotNumbers(shot.multiFrameShotNumbers);
    const filledShotNumbers = selectedShotNumbers.filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
    if (filledShotNumbers.length < KLING_MULTI_FRAME_SLOT_COUNT) {
        setError('Select 4 source shots for the 2x2 Kling panel.');
        return;
    }

    setBuildingKlingPanelShotIds((prev) => prev.includes(shotNumber) ? prev : [...prev, shotNumber]);

    try {
        const slotSources = await Promise.all(selectedShotNumbers.map(async (sourceShotNumber, index) => {
            if (typeof sourceShotNumber !== 'number' || !Number.isFinite(sourceShotNumber)) {
                throw new Error(`Slot ${index + 1} is empty.`);
            }
            const sourceShot = klingMultiFrameSourceMap.get(sourceShotNumber);
            if (!sourceShot) {
                throw new Error(`Shot ${sourceShotNumber} is no longer available for the panel.`);
            }
            const sourceUrl = getShotFrameGuideSourceUrl(sourceShot);
            if (!sourceUrl) {
                throw new Error(`Shot ${formatShotLabel(sourceShot)} has no storyboard/start/sketch frame.`);
            }
            const image = await loadImageElementFromUrl(sourceUrl);
            return { sourceShot, image };
        }));

        const { width, height } = asStarted(() => getKlingMultiFramePanelDimensions());
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            throw new Error('Canvas 2D context is not available for the Kling panel.');
        }

        const outerPadding = Math.round(Math.min(width, height) * 0.035);
        const gap = Math.round(Math.min(width, height) * 0.02);
        const cellWidth = Math.floor((width - (outerPadding * 2) - gap) / 2);
        const cellHeight = Math.floor((height - (outerPadding * 2) - gap) / 2);

        ctx.fillStyle = '#020617';
        ctx.fillRect(0, 0, width, height);

        ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
        ctx.fillRect(outerPadding - gap / 2, outerPadding - gap / 2, width - (outerPadding * 2) + gap, height - (outerPadding * 2) + gap);

        slotSources.forEach(({ sourceShot, image }, index) => {
            const col = index % 2;
            const row = Math.floor(index / 2);
            const x = outerPadding + (col * (cellWidth + gap));
            const y = outerPadding + (row * (cellHeight + gap));

            ctx.save();
            ctx.beginPath();
            ctx.rect(x, y, cellWidth, cellHeight);
            ctx.clip();
            drawCoverImage(ctx, image, x, y, cellWidth, cellHeight);
            ctx.restore();

            ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
            ctx.lineWidth = Math.max(2, Math.round(Math.min(width, height) * 0.003));
            ctx.strokeRect(x, y, cellWidth, cellHeight);

            const label = `Shot ${asStarted(() => formatShotLabel(sourceShot))}`;
            ctx.font = `700 ${Math.max(18, Math.round(Math.min(width, height) * 0.022))}px Arial`;
            const textWidth = ctx.measureText(label).width;
            const badgeHeight = Math.max(34, Math.round(Math.min(width, height) * 0.05));
            const badgeWidth = textWidth + 28;
            ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
            ctx.fillRect(x + 14, y + 14, badgeWidth, badgeHeight);
            ctx.fillStyle = '#f8fafc';
            ctx.fillText(label, x + 28, y + 14 + Math.round(badgeHeight * 0.68));
        });

        const panelUrl = canvas.toDataURL('image/jpeg', 0.92);
        // A source shot deleted while the images loaded: its frame must not come back through the panel (#42 review).
        const gone = filledShotNumbers.filter((value) => !latestShotsRef.current.some((entry) => entry.shot === value));
        if (gone.length || !latestShotsRef.current.some((entry) => entry.shot === shotNumber)) {
            setError(`Kling 2x2 panel for Shot ${asStarted(() => formatShotLabel(shot))} not created: a shot it used was deleted meanwhile. Pick its shots again.`);
            return;
        }
        // Checked again on the shot list itself: this view may be stale after leaving Project Hub.
        setShotPrompts((prev) => {
            const present = new Set(prev.map((entry) => entry.shot));
            if (!present.has(shotNumber) || filledShotNumbers.some((value) => !present.has(value))) return prev;
            return prev.map((entry) => (
                entry.shot === shotNumber
                    ? {
                        ...entry,
                        startFrameUrl: panelUrl,
                        multiFrameShotNumbers: selectedShotNumbers,
                    }
                    : entry
            ));
        });
        pushUiStatus(`Kling 2x2 panel created for Shot ${asStarted(() => formatShotLabel(shot))}.`);
    } catch (e) {
        handleError(e);
    } finally {
        setBuildingKlingPanelShotIds((prev) => prev.filter((value) => value !== shotNumber));
    }
};

export const parseKlingMultiPrompt = (value: string): Array<{ prompt: string; duration?: number }> => {
    const lines = (value || '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
    return lines
        .map((line) => {
            const durationMatch = line.match(/^(\d+(?:\.\d+)?)\s*[\|:]\s*(.+)$/);
            if (durationMatch) {
                const duration = Number(durationMatch[1]);
                const prompt = durationMatch[2].trim();
                return {
                    prompt,
                    duration: Number.isFinite(duration) && duration > 0 ? duration : undefined,
                };
            }
            return { prompt: line };
        })
        .filter((entry) => !!entry.prompt);
};

export const parseCsvList = (value: string): string[] => {
    return (value || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
};

export const parseElementList = (value: string): string[] => {
    return (value || '')
        .split(/\n|,/g)
        .map((item) => item.trim())
        .filter(Boolean);
};

export const buildKlingBindingsForShot = async (shot: ShotPrompt, settings: FilmingModelSettings = getGlobalFilmingSettings()) => {
    const { references } = projectStore.get();
    if (!settings.klingBindConceptElements) {
        return { referenceImages: undefined, elements: undefined };
    }
    const alignedShot = alignShotToConcept(shot, references);
    const targetNames = new Set(
        [
            ...(alignedShot.characters || []),
            ...((alignedShot.products || []) as string[]),
            alignedShot.environment || '',
        ]
            .map((name) => (name || '').trim().toLowerCase())
            .filter(Boolean)
    );
    // A reference list edited in the Advanced window decides: only its ticked Concept images are
    // bound, each with the exact image chosen there (sheet, outfit or view), not the base image.
    const editedList = shot.filmingReferences;
    const matched: Array<{ name: string; url: string }> = (editedList
        ? editedList
            .filter((entry) => entry.enabled !== false && entry.source === 'concept' && entry.url)
            // The image decides whose it is (labels can be renamed in Advanced).
            .map((entry) => ({ owner: referenceForImageUrl(references, entry.url) || findRefByName(references, leadingName(entry.label) || entry.label, () => true), url: entry.url }))
            .filter((entry): entry is { owner: ReferenceItem; url: string } => Boolean(entry.owner && targetNames.has(normalizeRefName(entry.owner.name))))
            .map((entry) => ({ name: entry.owner.name, url: entry.url }))
        : references
            .filter((ref) => ref.imageUrl && targetNames.has(ref.name.trim().toLowerCase()))
            .map((ref) => ({ name: ref.name, url: ref.imageUrl! })))
        .slice(0, 4);
    if (matched.length === 0) {
        return { referenceImages: undefined, elements: undefined };
    }
    const payloads = await Promise.all(matched.map((ref) => getBase64FromUrl(ref.url)));
    return {
        // Which image each binding is (the review before filming lists and can untick them).
        sources: matched,
        referenceImages: payloads,
        elements: payloads.map((payload, index) => ({
            type: 'image' as const,
            prompt: `Bind ${matched[index]?.name || `Reference ${index + 1}`}`,
            image: payload,
        })),
    };
};

export const buildVeoElementsHintForShot = (shot: ShotPrompt, settings: FilmingModelSettings = getGlobalFilmingSettings()) => {
    const { references } = projectStore.get();
    const manual = parseElementList(settings.veoElementsText);
    const conceptBound = settings.veoBindConceptElements
        ? references
            .filter((ref) => ref.imageUrl)
            // Characters only by the shot's cast, places and props only by its environment and
            // products; whole-word names ("Al" is not in "Hallway").
            .filter((ref) => (ref.type === 'character'
                ? !isOffCastCharacter(ref.name, references, alignShotToConcept(shot, references).characters)
                : [...((shot.products || []) as string[]), shot.environment || ''].some((name) => castNamesMatch(name, ref.name))))
            .slice(0, 3)
            .map((ref) => ref.name.trim())
        : [];
    const all = Array.from(new Set([...manual, ...conceptBound].filter(Boolean))).slice(0, 6);
    if (all.length === 0) return '';
    return `Element guidance: integrate these visual anchors consistently: ${all.join(', ')}.`;
};
