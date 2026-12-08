import React, { useMemo, useState } from 'react';
import type { ScriptSceneBlock } from '../../utils/directorScenes';
import { blockHasHeading, sceneBodyWithoutSlugline } from './sceneScriptText';

type SceneScriptPanelProps = {
    /** The scene shown in the Storyboard; null = whole-script view (panel hidden). */
    sceneNumber: number | null;
    blocks: ScriptSceneBlock[];
};

/** Read-only screenplay text of the selected scene, shown above its shots. Plain text only: the script never becomes markup. */
const SceneScriptPanel: React.FC<SceneScriptPanelProps> = ({ sceneNumber, blocks }) => {
    const [expanded, setExpanded] = useState(false);
    // Switching scenes starts collapsed again (state adjusted during render, React's recommended pattern).
    const [shownScene, setShownScene] = useState(sceneNumber);
    if (shownScene !== sceneNumber) {
        setShownScene(sceneNumber);
        setExpanded(false);
    }
    const [copied, setCopied] = useState(false);
    const hasHeadings = blocks.some(blockHasHeading);
    const block = sceneNumber === null ? undefined : blocks.find((item) => item.sceneNumber === sceneNumber);
    const body = useMemo(() => (block ? sceneBodyWithoutSlugline(block.slugline, block.text) : ''), [block]);
    // Only long scenes need the toggle; short ones fit inside the 40vh box anyway.
    const isLong = body.split('\n').length > 18 || body.length > 1600;

    if (sceneNumber === null || !hasHeadings) return null;
    if (!block) {
        return <p data-testid="scene-script-missing" className="px-1 text-xs text-gray-500">This scene number has no matching heading in the script.</p>;
    }

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(body ? `${block.slugline}\n\n${body}` : block.slugline);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
        } catch {
            setCopied(false);
        }
    };

    return (
        <section data-testid="scene-script-panel" className="rounded-xl border border-gray-700 bg-gray-800/70 p-4 text-gray-200">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <div className="text-[11px] text-gray-400">Scene {block.sceneNumber} of {blocks.length}</div>
                    <h3 className="mt-0.5 break-words font-mono text-sm font-bold uppercase tracking-wide text-white">{block.slugline}</h3>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    <button type="button" onClick={() => void copy()} className="rounded-md border border-gray-700 bg-gray-900 px-2.5 py-1 text-xs font-semibold text-gray-200 hover:bg-gray-800">
                        {copied ? 'Copied' : 'Copy'}
                    </button>
                    {isLong && (
                        <button type="button" onClick={() => setExpanded((value) => !value)} className="rounded-md border border-gray-700 bg-gray-900 px-2.5 py-1 text-xs font-semibold text-gray-200 hover:bg-gray-800">
                            {expanded ? 'Collapse' : 'Show all'}
                        </button>
                    )}
                </div>
            </div>
            {body
                ? <pre className={`mt-3 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-gray-200 ${expanded || !isLong ? '' : 'max-h-[40vh]'}`}>{body}</pre>
                : <p className="mt-3 text-xs text-gray-500">This scene has only its heading.</p>}
        </section>
    );
};

export default SceneScriptPanel;
