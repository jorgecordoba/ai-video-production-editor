import React from 'react';

export const FullResModal: React.FC<{
    url: string;
    title?: string;
    onClose: () => void;
}> = ({ url, title, onClose }) => (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6" onClick={onClose}>
        <div className="bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl w-full max-w-6xl max-h-[90vh] overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="p-4 border-b border-gray-800 flex items-center justify-between">
                <div className="text-sm font-bold text-white">{title || 'Full View'}</div>
                <button onClick={onClose} className="text-gray-400 hover:text-white text-xl font-bold">&times;</button>
            </div>
            <div className="bg-black p-4 overflow-auto max-h-[80vh]">
                <img src={url} className="w-full h-auto object-contain" alt={title || 'Full View'} />
            </div>
        </div>
    </div>
);
