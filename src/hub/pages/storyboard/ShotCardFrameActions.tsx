import { askToUse } from '../../../services/projectService';
import { imageDownload } from '../../../utils/imageLink';
import type { ShotPrompt } from '../../../types';
import { BoxIcon, BrushIcon, ChevronLeftIcon, ChevronRightIcon, DownloadIcon, ListIcon, MagicWandIcon, SparklesIcon, TrashIcon, UploadIcon } from '../../../components/icons';
import { scenePosition } from '../../../utils/shotEditing';
import ShotFrameActions from '../../../components/storyboard/ShotFrameActions';
import { setActiveInpaintShotId, setFullResView } from '../../state.ts';
import { projectStore } from '../../../project/session.ts';
import { formatShotLabel, getProjectScenes } from '../../scenes.ts';
import { handleDeleteShot, handleMoveShotToScene, handleMoveShotWithinScene, isShotBusy } from '../../shotEdit.ts';
import { handleGenerateShotImage } from '../../shotImage.ts';
import { openLibraryPicker } from '../../libraryPicker.ts';
import { openRelightForShot } from '../../relight.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { observer } from '../../../state/observer.ts';

/** Generate, upload, library and the menu of a shot's frame. */
export const ShotCardFrameActions = observer(function ShotCardFrameActions({ shot }: {
    shot: ShotPrompt;
}) {
    const { shotPrompts } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const projectScenes = getProjectScenes();
    const shotUploadId = `shot-upload-${shot.shot}`;
    const downloadShotUrl = shot.imageUrl || shot.sketchUrl;
    return (
        !shot.isSketching && (
            <ShotFrameActions
                shotLabel={formatShotLabel(shot)}
                hasImage={Boolean(shot.imageUrl)}
                busy={shot.isGenerating}
                onGenerate={() => { void handleGenerateShotImage(shot.shot, { review: true }); }}
                onUpload={() => document.getElementById(shotUploadId)?.click()}
                onLibrary={() => openLibraryPicker({ kind: 'shot', shot: shot.shot })}
                icons={{
                    generate: <MagicWandIcon className="w-3.5 h-3.5" />,
                    upload: <UploadIcon className="w-3.5 h-3.5" />,
                    library: <BoxIcon className="w-3.5 h-3.5" />,
                }}
                menuItems={[
                    { id: 'sketch', label: shot.sketchUrl ? 'Edit sketch' : 'Sketch layout', icon: <BrushIcon className="w-3.5 h-3.5" />, onSelect: () => { const base = shot.sketchUrl || shot.imageUrl; if (!base || askToUse(base)) setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, isSketching: true } : s)); } },
                    { id: 'full', label: 'Full view', disabled: !(shot.imageUrl || shot.sketchUrl), onSelect: () => setFullResView({ url: shot.imageUrl || shot.sketchUrl!, title: `Shot ${formatShotLabel(shot)}` }) },
                    { id: 'download', label: 'Download', icon: <DownloadIcon className="w-3.5 h-3.5" />, href: downloadShotUrl || undefined, disabled: !imageDownload(downloadShotUrl) },
                    { id: 'inpaint', label: 'Inpaint shot', icon: <SparklesIcon className="w-3.5 h-3.5" />, disabled: !shot.imageUrl, hint: shot.imageUrl ? undefined : 'Needs a frame first', onSelect: () => setActiveInpaintShotId(shot.shot) },
                    { id: 'relight', label: 'Relight', icon: <SparklesIcon className="w-3.5 h-3.5" />, disabled: !shot.imageUrl, hint: shot.imageUrl ? undefined : 'Needs a frame first', onSelect: () => openRelightForShot(shot.shot) },
                    ...(() => {
                        const busyHint = isShotBusy(shot) ? 'Wait until this shot finishes rendering' : undefined;
                        const position = scenePosition(shotPrompts, shot.shot);
                        const currentScene = Number.isFinite(shot.sceneNumber) ? Number(shot.sceneNumber) : null;
                        const noScene = position ? undefined : 'Assign a scene first (Move to scene)';
                        return [
                            { id: 'earlier', label: 'Move earlier in scene', icon: <ChevronLeftIcon className="w-3.5 h-3.5" />, separatorBefore: true, disabled: isShotBusy(shot) || !position || position.index === 0, hint: busyHint || noScene, onSelect: () => handleMoveShotWithinScene(shot, -1) },
                            { id: 'later', label: 'Move later in scene', icon: <ChevronRightIcon className="w-3.5 h-3.5" />, disabled: isShotBusy(shot) || !position || position.index >= position.count - 1, hint: busyHint || noScene, onSelect: () => handleMoveShotWithinScene(shot, 1) },
                            {
                                id: 'move-scene',
                                label: 'Move to scene…',
                                icon: <ListIcon className="w-3.5 h-3.5" />,
                                disabled: isShotBusy(shot) || projectScenes.length === 0,
                                hint: busyHint,
                                submenu: {
                                    title: 'Move to scene (goes last)',
                                    items: projectScenes.map((scene) => ({
                                        id: `scene-${scene.sceneNumber}`,
                                        label: `${scene.sceneNumber}. ${scene.slugline ? (scene.slugline.length > 38 ? `${scene.slugline.slice(0, 38)}…` : scene.slugline) : `Scene ${scene.sceneNumber}`}${scene.sceneNumber === currentScene ? ' (current)' : ''}`,
                                        hint: scene.slugline || undefined,
                                        disabled: scene.sceneNumber === currentScene,
                                        onSelect: () => handleMoveShotToScene(shot, scene.sceneNumber),
                                    })),
                                },
                            },
                            { id: 'delete', label: 'Delete shot', icon: <TrashIcon className="w-3.5 h-3.5" />, danger: true, separatorBefore: true, disabled: isShotBusy(shot), hint: busyHint, onSelect: () => handleDeleteShot(shot) },
                        ];
                    })(),
                ]}
            />
        )
    );
});
