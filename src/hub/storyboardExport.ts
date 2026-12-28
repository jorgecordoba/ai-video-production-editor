import { fileAddress } from '../utils/fileUrl';
import { screenOrder } from '../utils/shotOrder';
import { sequenceFromShots } from '../utils/sequence';
import { clipFileUrl, desktopSequenceSources } from '../utils/sequenceSources';
import { buildFcpxml, downloadTextFile } from '../utils/fcpxmlExport';
import { backend } from '../backend/client.ts';
import { analyzeProjectDraft } from '../services/geminiService';
import { rememberStart } from '../state/store.ts';
import { getDirectorPersonaMeta, getDirectorPersonas, getShotPersonaId } from './personas.ts';
import { formatShotLabel, getSelectedSceneWallScene, getStoryboardSceneFilteringAvailable, getStoryboardVisibleShots } from './scenes.ts';
import { CAMERA_PRESETS, LENS_PRESETS } from './prompts/presets.ts';
import { projectStore } from '../project/session.ts';
import { hub, setIsLoading, setReviewFeedback } from './state.ts';
import { handleError, messagesOfProject, pushUiStatus, setError } from './status.ts';
import { app } from '../app/appState.ts';
import { onHost } from '../utils/hostFolder.ts';
import { getSessionWriters, keepToProject } from '../project/lifecycle/sessionWriters.ts';

export const escapeHtml = (value: string) => {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};

export const sanitizeFileSegment = (value: string) => {
    const cleaned = value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64);
    return cleaned || 'storyboard';
};

export const toDataUrl = async (blob: Blob) => {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            if (typeof reader.result === 'string') {
                resolve(reader.result);
                return;
            }
            reject(new Error('Failed to read blob.'));
        };
        reader.onerror = () => reject(reader.error || new Error('Failed to read blob.'));
        reader.readAsDataURL(blob);
    });
};

export const resolveStoryboardExportImage = async (url?: string) => {
    if (!url) return '';
    if (url.startsWith('data:')) return url;
    if (!url.startsWith('blob:')) return fileAddress(url); // the backend makes the PDF, and reads the file itself

    try {
        const response = await fetch(url);
        if (!response.ok) return url;
        const blob = await response.blob();
        return await toDataUrl(blob);
    } catch {
        return url;
    }
};

export const buildStoryboardExportHtml = async () => {
    const { storyBible } = projectStore.get();
    const { storyboardSceneView, visualStyle, cameraPresetId, lensPresetId } = hub.get();
    const storyboardVisibleShots = getStoryboardVisibleShots();
    const storyboardSceneFilteringAvailable = getStoryboardSceneFilteringAvailable();
    const selectedSceneWallScene = getSelectedSceneWallScene();
    const directorPersonas = getDirectorPersonas();
    const directorPersonaMeta = getDirectorPersonaMeta();
    const asStarted = rememberStart();
    const exportShots = screenOrder(storyboardVisibleShots);
    if (exportShots.length === 0) {
        throw new Error('No storyboard shots available to export.');
    }

    const exportedAt = new Date();
    const projectTitle = storyBible.title?.trim() || 'Untitled Project';
    const scopeLabel = storyboardSceneFilteringAvailable && storyboardSceneView === 'selected'
        ? `Selected Scene${selectedSceneWallScene?.sceneNumber ? ` ${selectedSceneWallScene.sceneNumber}` : ''}`
        : 'All Visible Shots';
    const logline = storyBible.logline?.trim();
    const styleLabel = visualStyle?.trim() || 'Not set';

    const shotCards = await Promise.all(exportShots.map(async (shot) => {
        const cameraPreset = CAMERA_PRESETS.find((preset) => preset.id === (shot.cameraPresetId || cameraPresetId));
        const lensPreset = LENS_PRESETS.find((preset) => preset.id === (shot.lensPresetId || lensPresetId));
        const personaLabel = (directorPersonas.find((persona) => persona.id === getShotPersonaId(shot)) || directorPersonaMeta)?.label || 'Default';
        const imageSrc = await resolveStoryboardExportImage(shot.imageUrl || shot.sketchUrl);
        const tags = [
            ...shot.characters.map((name) => ({ label: name, type: 'character' })),
            ...(shot.environment ? [{ label: shot.environment, type: 'environment' as const }] : []),
            ...((shot.products || []).map((name) => ({ label: name, type: 'product' }))),
        ];
        const tagMarkup = tags.length > 0
            ? `<div class="tag-row">${tags.map((tag) => `<span class="tag tag-${tag.type}">${escapeHtml(tag.label)}</span>`).join('')}</div>`
            : '';
        const voiceText = shot.voiceoverText?.trim();
        const motionPrompt = shot.motionPrompt?.trim();
        const contextRows = (shot.contextReferences || [])
            .filter((ref) => (ref.name || '').trim() || (ref.purpose || '').trim())
            .slice(0, 4)
            .map((ref) => `<li><strong>${escapeHtml((ref.name || ref.tag || 'Reference').trim())}</strong>${ref.purpose?.trim() ? `: ${escapeHtml(ref.purpose.trim())}` : ''}</li>`)
            .join('');

        return `
            <article class="shot-card">
                <div class="shot-media ${imageSrc ? '' : 'shot-media-empty'}">
                    ${imageSrc
                        ? `<img src="${escapeHtml(imageSrc)}" alt="Shot ${escapeHtml(asStarted(() => formatShotLabel(shot)))}" />`
                        : `<div class="shot-placeholder">No storyboard frame</div>`}
                </div>
                <div class="shot-body">
                    <div class="shot-topline">
                        <div>
                            <div class="shot-label">Shot ${escapeHtml(asStarted(() => formatShotLabel(shot)))}</div>
                            <div class="shot-meta-line">Director: ${escapeHtml(personaLabel)}</div>
                        </div>
                        <div class="shot-meta">
                            <span>Camera: ${escapeHtml(cameraPreset?.label || 'Auto')}</span>
                            <span>Lens: ${escapeHtml(lensPreset?.label || 'Auto')}</span>
                        </div>
                    </div>
                    <p class="shot-description">${escapeHtml(shot.description || shot.prompt || 'No description')}</p>
                    ${tagMarkup}
                    <div class="detail-block">
                        <div class="detail-label">Prompt</div>
                        <div class="detail-copy mono">${escapeHtml(shot.prompt || 'No prompt')}</div>
                    </div>
                    ${motionPrompt ? `
                        <div class="detail-block">
                            <div class="detail-label">Motion Prompt</div>
                            <div class="detail-copy">${escapeHtml(motionPrompt)}</div>
                        </div>
                    ` : ''}
                    ${voiceText ? `
                        <div class="detail-block">
                            <div class="detail-label">Voiceover</div>
                            <div class="detail-copy">${escapeHtml(voiceText)}</div>
                        </div>
                    ` : ''}
                    ${contextRows ? `
                        <div class="detail-block">
                            <div class="detail-label">Context References</div>
                            <ul class="context-list">${contextRows}</ul>
                        </div>
                    ` : ''}
                </div>
            </article>
        `;
    }));

    return `
        <!doctype html>
        <html lang="en">
            <head>
                <meta charset="utf-8" />
                <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file: data: blob: https:; style-src 'unsafe-inline'" />
                <title>${escapeHtml(projectTitle)} Storyboard</title>
                <style>
                    @page {
                        size: A4 landscape;
                        margin: 12mm;
                    }
                    * {
                        box-sizing: border-box;
                    }
                    html, body {
                        margin: 0;
                        padding: 0;
                        font-family: Arial, Helvetica, sans-serif;
                        color: #0f172a;
                        background: #f8fafc;
                    }
                    body {
                        padding: 0;
                    }
                    .report {
                        display: flex;
                        flex-direction: column;
                        gap: 12px;
                    }
                    .summary {
                        background: linear-gradient(135deg, #0f172a, #1e293b 60%, #334155);
                        color: #f8fafc;
                        border-radius: 18px;
                        padding: 18px 22px;
                        break-inside: avoid;
                    }
                    .eyebrow {
                        font-size: 11px;
                        letter-spacing: 0.18em;
                        text-transform: uppercase;
                        opacity: 0.72;
                        margin-bottom: 10px;
                    }
                    h1 {
                        margin: 0;
                        font-size: 28px;
                        line-height: 1.1;
                    }
                    .logline {
                        margin: 10px 0 0;
                        font-size: 13px;
                        line-height: 1.5;
                        color: rgba(248, 250, 252, 0.88);
                        max-width: 900px;
                    }
                    .summary-grid {
                        display: grid;
                        grid-template-columns: repeat(4, minmax(0, 1fr));
                        gap: 10px;
                        margin-top: 16px;
                    }
                    .summary-card {
                        background: rgba(255, 255, 255, 0.08);
                        border: 1px solid rgba(255, 255, 255, 0.14);
                        border-radius: 12px;
                        padding: 10px 12px;
                    }
                    .summary-label {
                        font-size: 10px;
                        text-transform: uppercase;
                        letter-spacing: 0.14em;
                        opacity: 0.68;
                        margin-bottom: 6px;
                    }
                    .summary-value {
                        font-size: 13px;
                        font-weight: 700;
                    }
                    .shot-card {
                        background: #ffffff;
                        border: 1px solid #dbe4f0;
                        border-radius: 18px;
                        overflow: hidden;
                        display: grid;
                        grid-template-columns: 40% 60%;
                        min-height: 250px;
                        break-inside: avoid;
                        page-break-inside: avoid;
                        box-shadow: 0 10px 30px rgba(15, 23, 42, 0.06);
                    }
                    .shot-media {
                        background: #0f172a;
                        min-height: 250px;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        overflow: hidden;
                    }
                    .shot-media img {
                        width: 100%;
                        height: 100%;
                        object-fit: cover;
                        display: block;
                    }
                    .shot-media-empty {
                        background: linear-gradient(135deg, #1f2937, #111827);
                    }
                    .shot-placeholder {
                        color: rgba(255, 255, 255, 0.7);
                        font-size: 14px;
                        letter-spacing: 0.08em;
                        text-transform: uppercase;
                    }
                    .shot-body {
                        padding: 16px 18px;
                        display: flex;
                        flex-direction: column;
                        gap: 10px;
                    }
                    .shot-topline {
                        display: flex;
                        align-items: flex-start;
                        justify-content: space-between;
                        gap: 12px;
                    }
                    .shot-label {
                        font-size: 22px;
                        font-weight: 800;
                        line-height: 1.1;
                        margin-bottom: 4px;
                    }
                    .shot-meta-line {
                        font-size: 11px;
                        color: #475569;
                        text-transform: uppercase;
                        letter-spacing: 0.12em;
                    }
                    .shot-meta {
                        display: flex;
                        flex-direction: column;
                        gap: 4px;
                        align-items: flex-end;
                        font-size: 11px;
                        color: #334155;
                        text-align: right;
                    }
                    .shot-description {
                        margin: 0;
                        font-size: 13px;
                        line-height: 1.5;
                        color: #1e293b;
                    }
                    .tag-row {
                        display: flex;
                        flex-wrap: wrap;
                        gap: 6px;
                    }
                    .tag {
                        display: inline-flex;
                        align-items: center;
                        border-radius: 999px;
                        padding: 4px 8px;
                        font-size: 10px;
                        font-weight: 700;
                        letter-spacing: 0.04em;
                    }
                    .tag-character {
                        background: #ede9fe;
                        color: #6d28d9;
                    }
                    .tag-environment {
                        background: #ccfbf1;
                        color: #0f766e;
                    }
                    .tag-product {
                        background: #fce7f3;
                        color: #be185d;
                    }
                    .detail-block {
                        border-top: 1px solid #e2e8f0;
                        padding-top: 8px;
                    }
                    .detail-label {
                        font-size: 10px;
                        font-weight: 800;
                        letter-spacing: 0.14em;
                        text-transform: uppercase;
                        color: #64748b;
                        margin-bottom: 5px;
                    }
                    .detail-copy {
                        font-size: 11px;
                        line-height: 1.45;
                        color: #334155;
                        white-space: pre-wrap;
                        word-break: break-word;
                    }
                    .mono {
                        font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
                        font-size: 10.5px;
                    }
                    .context-list {
                        margin: 0;
                        padding-left: 18px;
                        font-size: 11px;
                        line-height: 1.45;
                        color: #334155;
                    }
                </style>
            </head>
            <body>
                <main class="report">
                    <section class="summary">
                        <div class="eyebrow">AI Video Production Editor</div>
                        <h1>${escapeHtml(projectTitle)} Storyboard</h1>
                        ${logline ? `<p class="logline">${escapeHtml(logline)}</p>` : ''}
                        <div class="summary-grid">
                            <div class="summary-card">
                                <div class="summary-label">Shots</div>
                                <div class="summary-value">${exportShots.length}</div>
                            </div>
                            <div class="summary-card">
                                <div class="summary-label">Scope</div>
                                <div class="summary-value">${escapeHtml(scopeLabel)}</div>
                            </div>
                            <div class="summary-card">
                                <div class="summary-label">Style</div>
                                <div class="summary-value">${escapeHtml(styleLabel)}</div>
                            </div>
                            <div class="summary-card">
                                <div class="summary-label">Exported</div>
                                <div class="summary-value">${escapeHtml(exportedAt.toLocaleString())}</div>
                            </div>
                        </div>
                    </section>
                    ${shotCards.join('')}
                </main>
            </body>
        </html>
    `;
};

export const openStoryboardPdfPrintWindow = (html: string) => {
    const blob = new Blob([html], { type: 'text/html' });
    const iframeUrl = URL.createObjectURL(blob);
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    iframe.style.border = '0';

    const cleanup = () => {
        window.setTimeout(() => {
            URL.revokeObjectURL(iframeUrl);
            iframe.remove();
        }, 1000);
    };

    iframe.onload = () => {
        const frameWindow = iframe.contentWindow;
        if (!frameWindow) {
            cleanup();
            return;
        }

        const handleAfterPrint = () => {
            frameWindow.removeEventListener('afterprint', handleAfterPrint);
            cleanup();
        };

        frameWindow.addEventListener('afterprint', handleAfterPrint);
        window.setTimeout(() => {
            try {
                frameWindow.focus();
                frameWindow.print();
            } catch {
                cleanup();
            }
        }, 300);
    };

    iframe.src = iframeUrl;
    document.body.appendChild(iframe);
};

export const handleExportXml = async (target: 'premiere' | 'resolve') => {
    const { storyBible, shotPrompts } = projectStore.get();
    const { projectPath } = app.get();
    try {
        const cut = await sequenceFromShots({ projectName: storyBible.title || 'Rough Cut', shots: screenOrder(shotPrompts), labelOf: formatShotLabel }, desktopSequenceSources(projectPath));
        const xml = buildFcpxml(cut, clipFileUrl(projectPath, onHost(backend().hostFolder, projectPath), backend().hostFolder));
        const projectSegment = sanitizeFileSegment(storyBible.title || 'ai_video_studio');
        downloadTextFile(`${projectSegment}_${target}.fcpxml`, xml, 'application/xml');
        pushUiStatus(['Rough cut exported.', ...cut.notes].join(' '));
    } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setError(msg);
    }
};

export const handleExportStoryboardPdf = async () => {
    const { setIsLoading, handleError, pushUiStatus } = messagesOfProject();
    const { storyBible } = projectStore.get();
    const { projectPath } = app.get();
    try {
        setIsLoading('Exporting Storyboard PDF...');
        const html = await buildStoryboardExportHtml();
        const defaultFileName = `${sanitizeFileSegment(storyBible.title || 'storyboard')}-storyboard.pdf`;
        const exportApi = backend().project?.exportStoryboardPdf;

        if (exportApi) {
            const result = await exportApi({
                folderPath: projectPath,
                defaultFileName,
                html,
            });
            if (result.canceled) return;
            if (!result.ok) {
                throw new Error(result.error || 'Storyboard PDF export failed.');
            }
            pushUiStatus(result.outputPath ? `Storyboard PDF exported to ${result.outputPath}` : 'Storyboard PDF exported.');
            return;
        }

        openStoryboardPdfPrintWindow(html);
        pushUiStatus('Print dialog opened. Choose "Save as PDF" to export.');
    } catch (e) {
        handleError(e);
    } finally {
        setIsLoading(false);
    }
};

// --- Review Phase Logic ---
export const handleAnalyzeDraft = async () => {
    const { setIsLoading, handleError } = messagesOfProject();
    const inProject = keepToProject();
    const { shotPrompts, storyBible } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    setIsLoading("Analyzing Project Draft for Consistency...");
    try {
        const draftData = shotPrompts.map(s => ({
            shot: s.shot,
            description: s.description,
            prompt: s.prompt,
            imageUrl: s.imageUrl
        }));

        const feedback = await inProject(analyzeProjectDraft(storyBible.script, storyBible.productionGuidelines, draftData));
        setReviewFeedback(feedback);

        if (feedback.shotSpecificFeedback) {
            setShotPrompts(prev => prev.map(shot => {
                const specific = feedback.shotSpecificFeedback.find(f => f.shot === shot.shot);
                return specific ? { ...shot, aiFeedback: specific.feedback } : shot;
            }));
        }

    } catch (e) {
        handleError(e);
    } finally {
        setIsLoading(false);
    }
};
