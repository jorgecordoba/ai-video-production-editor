import React from 'react';
import { showable } from '../utils/showable';

interface ProjectNoticeProps {
    title: string;
    text: string;
    onOpenFolder: () => void;
    onClose: () => void;
}

/** Something about the project just opened that the user has to know; it stays until it is closed (#84, #96). */
export const ProjectNotice: React.FC<ProjectNoticeProps> = ({ title, text, onOpenFolder, onClose }) => (
    <div className="app-banner app-banner--warm" role="alert">
        <div className="min-w-0 flex-1 basis-80">
            <div className="app-banner__title">{title}</div>
            <div className="app-banner__text [overflow-wrap:anywhere]">{showable(text)}</div>
        </div>
        <div className="app-banner__chips">
            <button type="button" className="app-banner__action" onClick={onOpenFolder}>Open project folder</button>
            <button type="button" className="app-banner__action" onClick={onClose}>Close</button>
        </div>
    </div>
);
