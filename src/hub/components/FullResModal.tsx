import React from 'react';
import { HubWindow } from './HubWindow.tsx';

export const FullResModal: React.FC<{
    url: string;
    title?: string;
    onClose: () => void;
}> = ({ url, title, onClose }) => (
    <HubWindow label={title || 'Full View'} onEscape={onClose} onClickOutside={onClose}>
        <div className="app-modal-header p-4 flex items-center justify-between">
            <div className="text-sm font-bold text-white">{title || 'Full View'}</div>
            <button onClick={onClose} className="text-gray-400 hover:text-white text-xl font-bold" aria-label="Close">&times;</button>
        </div>
        {/* The whole picture, whatever its shape (#227). */}
        <div className="bg-black p-4 h-[80vh] min-h-0">
            <img src={url} className="w-full h-full object-contain" alt={title || 'Full View'} />
        </div>
    </HubWindow>
);
