import type { RecentProject } from '../../types';
import { FolderIcon } from '../../components/icons';
import { handleOpenRecentProject } from '../../project/lifecycle/open.ts';
import { openProjectPicker } from '../appLinks.ts';
import { observer } from '../../state/observer.ts';
import { app } from '../../app/appState.ts';
import { getGroupedRecentProjects, getHasGrouping } from '../libraryPicker.ts';

export const renderProjectCard = (project: RecentProject) => (
    <div key={project.path} className="app-card p-4 flex flex-col gap-3">
        <div>
            <p className="text-sm font-semibold text-white truncate">{project.name}</p>
            <p className="text-xs text-gray-400 truncate">{project.path}</p>
            {(project.projectGroup || project.projectSubgroup) && (
                <p className="text-[10px] text-indigo-300 uppercase tracking-wide mt-1">
                    {project.projectGroup || 'Project'}
                    {project.projectSubgroup ? ` · ${project.projectSubgroup}` : ''}
                </p>
            )}
        </div>
        <div className="text-[10px] uppercase tracking-wider text-gray-500">
            <span>Opened {new Date(project.lastOpened).toLocaleString()}</span>
            {project.lastSavedAt && (
                <span className="block">Saved {new Date(project.lastSavedAt).toLocaleString()}</span>
            )}
        </div>
        <button
            onClick={() => handleOpenRecentProject(project.path)}
            className="mt-auto app-button app-secondary text-xs"
        >
            Open Project
        </button>
    </div>
);

export const LibraryPhase = observer(function LibraryPhase() {
    const { recentProjects } = app.get();
    const hasGrouping = getHasGrouping();
    const groupedRecentProjects = getGroupedRecentProjects();
    return (
        <div className="space-y-6">
            <div className="phase-bar phase-bar__row">
                <div>
                    <h2 className="text-2xl font-semibold text-white">Projects</h2>
                    <p className="text-gray-400 text-sm">Open a saved workspace or switch to a different project folder.</p>
                </div>
                <button
                    onClick={openProjectPicker}
                    className="app-button app-primary"
                >
                    Open Project Folder
                </button>
            </div>
            {recentProjects.length === 0 ? (
                <div className="app-panel flex flex-col items-center justify-center py-20 border-2 border-dashed border-gray-700">
                    <FolderIcon className="w-12 h-12 text-gray-600 mb-4" />
                    <p className="text-gray-400 text-sm">No recent projects yet. Save a project to see it here.</p>
                </div>
            ) : hasGrouping ? (
                <div className="space-y-6">
                    {groupedRecentProjects.map(group => (
                        <div key={group.name} className="space-y-4">
                            {group.name !== 'Ungrouped' && (
                                <div className="text-xs font-bold uppercase tracking-widest text-indigo-300">
                                    {group.name}
                                </div>
                            )}
                            {group.subgroups.map(subgroup => (
                                <div key={`${group.name}-${subgroup.name || 'default'}`} className="space-y-3">
                                    {subgroup.name && (
                                        <div className="text-[10px] uppercase tracking-wider text-gray-400">
                                            {subgroup.name}
                                        </div>
                                    )}
                                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                                        {subgroup.projects.map(renderProjectCard)}
                                    </div>
                                </div>
                            ))}
                        </div>
                    ))}
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {recentProjects.map(renderProjectCard)}
                </div>
            )}
        </div>
    );
});
