import LocalAiWorkspace from '../workspaces/LocalAiWorkspace';
import ProjectHubWorkspace from '../workspaces/ProjectHubWorkspace';
import CloudSyncWorkspace from '../workspaces/CloudSyncWorkspace';
import { backend } from '../backend/client.ts';
import OutfitWorkspace from '../workspaces/OutfitWorkspace';
import AssetLibraryWorkspace from '../workspaces/AssetLibraryWorkspace';
import EditWorkspace from '../workspaces/EditWorkspace';
import ImageGenerationWorkspace from '../workspaces/ImageGenerationWorkspace';
import VideoGenerationWorkspace from '../workspaces/VideoGenerationWorkspace';
import UpscaleWorkspace from '../workspaces/UpscaleWorkspace';
import VoiceWorkspace from '../workspaces/VoiceWorkspace';
import ReviewWorkspace from '../workspaces/ReviewWorkspace';
import RequestsWorkspace from '../workspaces/RequestsWorkspace';
import MoodboardWorkspace from '../workspaces/MoodboardWorkspace';
import ExportWorkspace from '../workspaces/ExportWorkspace';
import { handleAddMedia, handleAnimateImage, handleImportLibraryAsset } from './library.ts';
import {
    getSequenceMarkers,
    getTimelineClips,
    getTimelineTracks,
    projectStore,
    setMediaItems,
    setReferences,
    setSequenceMarkers,
    setStoryBible,
    setTimelineClips,
} from '../project/session.ts';
import {
    app,
    setActiveTrackId,
    setActiveWorkspace,
    setIsSnappingEnabled,
    setNamingTemplates,
    setPlayheadPosition,
    setReviewData,
    setSelectedClipId,
    setVideoGenSeed,
} from './appState.ts';
import {
    addTimelineTrack,
    deleteClip,
    duplicateSelectedClip,
    getMediaById,
    handleImportTimelineOtio,
    placeOnTimeline,
    removeTimelineTrack,
    splitHere,
    togglePlayback,
    toggleSelectedClip,
    updateTimelineTrack,
} from './timelineActions.ts';
import { observer } from '../state/observer.ts';
import { getSessionWriters } from '../project/lifecycle/sessionWriters.ts';
import { changeProjectSync, confirmCloudLink, handleReloadProject, pullProjectFromCloud, pushProjectToCloud } from '../project/lifecycle/cloud.ts';
import { restoreLibraryItem } from '../project/lifecycle/restoreItem.ts';
import { getEffectiveCostRates } from './effectiveCostRates.ts';

// --- Render ---
/** The page of the workspace shown. Each page reads its own values: an edit renders that page, not the shell. */
export const ActiveWorkspace = observer(function ActiveWorkspace() {
    const { activeWorkspace } = app.get();

    switch (activeWorkspace) {
        case 'PROJECT':
            return <ProjectHubWorkspace />;
        case 'CLOUD_SYNC':
            return (
                <CloudSyncPage />
            );
        case 'OUTFIT':
            return (
                <OutfitPage />
            );
        case 'ASSET_LIBRARY': return (
            <LibraryPage />
        );
        case 'EDIT': return (
            <EditPage />
        );
        case 'IMAGE_GEN': return (
            <ImagePage />
        );
        case 'VIDEO_GEN': return (
            <VideoPage />
        );
        case 'UPSCALE': return (
            <UpscalePage />
        );
        case 'VOICE': return <VoicePage />;
        case 'REVIEW': return (
            <ReviewPage />
        );
        case 'REQUESTS': return (
            <RequestsPage />
        );
        case 'MOODBOARD': return (
            <MoodboardPage />
        );
        case 'LOCAL_AI': return <LocalAiWorkspace />;
        case 'EXPORT': return <ExportPage />;
        default: return <ProjectHubWorkspace />;
    }
});

export const CloudSyncPage = observer(function CloudSyncPage() {
    const { projectPath, projectSync, projectCollaboration, projectSyncStatus } = app.get();
    return (
        <CloudSyncWorkspace
            projectPath={projectPath}
            projectSync={projectSync}
            setProjectSync={changeProjectSync}
            lastModifiedBy={projectCollaboration.lastModifiedBy}
            lastModifiedAt={projectCollaboration.lastModifiedAt}
            syncStatus={projectSyncStatus}
            onReloadProject={handleReloadProject}
            onPushToCloud={() => {
                if (projectPath && backend().project && confirmCloudLink('Upload this project to:')) {
                    pushProjectToCloud(projectPath, { byHand: true });
                }
            }}
            onPullFromCloud={() => {
                if (backend().project && confirmCloudLink('Replace this project with the one in:')) {
                    pullProjectFromCloud();
                }
            }}
        />
    );
});

export const OutfitPage = observer(function OutfitPage() {
    const { references } = projectStore.get();
    return (
        <OutfitWorkspace
            references={references}
            setReferences={setReferences}
            onOpenProject={() => setActiveWorkspace('PROJECT')}
        />
    );
});

export const LibraryPage = observer(function LibraryPage() {
    const { projectName, projectPath, recentProjects } = app.get();
    const { storyBible, mediaItems, references, shotPrompts } = projectStore.get();
    const sessionWriters = getSessionWriters();
    const mediaById = getMediaById();
    return (
        <AssetLibraryWorkspace
            currentProjectName={projectName || storyBible.title}
            currentProjectPath={projectPath}
            mediaItems={mediaItems}
            references={references}
            shotPrompts={shotPrompts}
            recentProjects={recentProjects}
            onAddStockImage={(item) => setMediaItems((prev) => [...prev, item])}
            onAddGeneratedMedia={sessionWriters.addGeneratedMedia}
            onImportFiles={handleAddMedia}
            onAddToTimeline={(mediaId) => { const media = mediaById.get(mediaId); return Boolean(media && placeOnTimeline(media)); }}
            onAddFromProject={async (asset) => Boolean(await handleImportLibraryAsset(asset))}
            onUpdateMedia={sessionWriters.setMediaItemsInWholeHistory}
            onRestoreToShot={restoreLibraryItem}
            folders={storyBible.libraryFolders}
            onChangeFolders={(libraryFolders) => setStoryBible((prev) => ({ ...prev, libraryFolders }))}
        />
    );
});

export const EditPage = observer(function EditPage() {
    const { mediaItems } = projectStore.get();
    const { waveformCache, selectedClipId, activeTrackId, playheadPosition, isPlaying, isSnappingEnabled, projectPath } = app.get();
    const mediaById = getMediaById();
    const timelineClips = getTimelineClips();
    const timelineTracks = getTimelineTracks();
    const sequenceMarkers = getSequenceMarkers();
    const sessionWriters = getSessionWriters();
    return (
        <EditWorkspace
            mediaItems={mediaItems}
            mediaById={mediaById}
            timelineClips={timelineClips}
            timelineTracks={timelineTracks}
            waveforms={waveformCache}
            markers={sequenceMarkers}
            selectedClipId={selectedClipId}
            activeTrackId={activeTrackId}
            playhead={playheadPosition}
            isPlaying={isPlaying}
            isSnapping={isSnappingEnabled}
            projectPath={projectPath}
            onClipsChange={setTimelineClips}
            onSelectClip={setSelectedClipId}
            onSelectTrack={setActiveTrackId}
            onAddTrack={addTimelineTrack}
            onUpdateTrack={updateTimelineTrack}
            onRemoveTrack={removeTimelineTrack}
            onMarkersChange={setSequenceMarkers}
            onSeek={setPlayheadPosition}
            onTogglePlayback={togglePlayback}
            onToggleSnapping={() => setIsSnappingEnabled((value) => !value)}
            onPlaceMedia={placeOnTimeline}
            onSplit={splitHere}
            onDelete={(close) => deleteClip(selectedClipId, close)}
            onDuplicate={duplicateSelectedClip}
            onToggleClip={toggleSelectedClip}
            onAddGeneratedMedia={sessionWriters.addGeneratedMedia}
            onImportFiles={handleAddMedia}
            onImportOtio={handleImportTimelineOtio}
            onOpenLibrary={() => setActiveWorkspace('ASSET_LIBRARY')}
            onOpenExport={() => setActiveWorkspace('EXPORT')}
        />
    );
});

export const ImagePage = observer(function ImagePage() {
    const { storyBible, mediaItems, references, shotPrompts, videoRunwayPendingTasks } = projectStore.get();
    const { uiMode, apiKeyReady, recentProjects, projectName, projectPath } = app.get();
    const sessionWriters = getSessionWriters();
    const effectiveCostRates = getEffectiveCostRates();
    return (
        <ImageGenerationWorkspace
            productionFormatId={storyBible.productionFormat}
            uiMode={uiMode}
            apiKeyReady={apiKeyReady}
            onAddGeneratedMedia={sessionWriters.addGeneratedMedia}
            mediaItems={mediaItems}
            references={references}
            shotPrompts={shotPrompts}
            recentProjects={recentProjects}
            currentProjectName={projectName || storyBible.title}
            currentProjectPath={projectPath}
            costRates={effectiveCostRates}
            onAnimateImage={handleAnimateImage}
            runwayPendingTasks={videoRunwayPendingTasks}
            onRunwayPendingTasksChange={sessionWriters.setVideoRunwayPendingTasks}
            isProjectSessionCurrent={sessionWriters.isCurrent}
        />
    );
});

export const VideoPage = observer(function VideoPage() {
    const { storyBible, mediaItems, references, shotPrompts, videoRunwayPendingTasks } = projectStore.get();
    const { apiKeyReady, recentProjects, projectName, projectPath, videoGenSeed } = app.get();
    const sessionWriters = getSessionWriters();
    const effectiveCostRates = getEffectiveCostRates();
    return (
        <VideoGenerationWorkspace
            productionFormatId={storyBible.productionFormat}
            apiKeyReady={apiKeyReady}
            onAddGeneratedMedia={sessionWriters.addGeneratedMedia}
            mediaItems={mediaItems}
            references={references}
            shotPrompts={shotPrompts}
            recentProjects={recentProjects}
            currentProjectName={projectName || storyBible.title}
            currentProjectPath={projectPath}
            costRates={effectiveCostRates}
            seedImage={videoGenSeed}
            onConsumeSeed={() => setVideoGenSeed(null)}
            runwayPendingTasks={videoRunwayPendingTasks}
            onRunwayPendingTasksChange={sessionWriters.setVideoRunwayPendingTasks}
        />
    );
});

export const UpscalePage = observer(function UpscalePage() {
    const { apiKeyReady, recentProjects, projectName, projectPath } = app.get();
    const { mediaItems, references, shotPrompts, storyBible } = projectStore.get();
    const effectiveCostRates = getEffectiveCostRates();
    const sessionWriters = getSessionWriters();
    return (
        <UpscaleWorkspace
            apiKeyReady={apiKeyReady}
            costRates={effectiveCostRates}
            onAddGeneratedMedia={sessionWriters.addGeneratedMedia}
            mediaItems={mediaItems}
            references={references}
            shotPrompts={shotPrompts}
            recentProjects={recentProjects}
            currentProjectName={projectName || storyBible.title}
            currentProjectPath={projectPath}
        />
    );
});

export const VoicePage = observer(function VoicePage() {
    const { references, storyBible, mediaItems } = projectStore.get();
    return (
        <VoiceWorkspace references={references} setReferences={setReferences} storyBible={storyBible} setStoryBible={setStoryBible} mediaItems={mediaItems} />
    );
});

export const ReviewPage = observer(function ReviewPage() {
    const { reviewData, projectName, profiles, activeProfileId, namingTemplates } = app.get();
    const { storyBible, references, shotPrompts, mediaItems } = projectStore.get();
    return (
        <ReviewWorkspace
            reviewData={reviewData}
            setReviewData={setReviewData}
            projectName={projectName || storyBible.title}
            storyBible={storyBible}
            references={references}
            shotPrompts={shotPrompts}
            mediaItems={mediaItems}
            profiles={profiles}
            activeProfileId={activeProfileId}
            namingTemplates={namingTemplates}
            setNamingTemplates={setNamingTemplates}
        />
    );
});

export const RequestsPage = observer(function RequestsPage() {
    const { reviewData } = app.get();
    const { shotPrompts, storyBible } = projectStore.get();
    return (
        <RequestsWorkspace
            reviewData={reviewData}
            setReviewData={setReviewData}
            shotPrompts={shotPrompts}
            storyBible={storyBible}
        />
    );
});

export const MoodboardPage = observer(function MoodboardPage() {
    const { storyBible } = projectStore.get();
    return (
        <MoodboardWorkspace
            storyBible={storyBible}
            setStoryBible={setStoryBible}
        />
    );
});

export const ExportPage = observer(function ExportPage() {
    const { mediaItems, storyBible } = projectStore.get();
    const { projectPath, projectName, mcpExtras } = app.get();
    const timelineClips = getTimelineClips();
    const timelineTracks = getTimelineTracks();
    const sequenceMarkers = getSequenceMarkers();
    return (
        <ExportWorkspace mediaItems={mediaItems} timelineClips={timelineClips} timelineTracks={timelineTracks} markers={sequenceMarkers} projectPath={projectPath} projectName={projectName || storyBible.title || null} hasSavedMix={Boolean(mcpExtras.soundMix)} />
    );
});
