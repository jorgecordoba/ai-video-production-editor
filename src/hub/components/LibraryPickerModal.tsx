import type { LibraryAsset } from '../types.ts';
import React from 'react';

export const LibraryPickerModal: React.FC<{
    isOpen: boolean;
    assets: LibraryAsset[];
    isLoading: boolean;
    error?: string | null;
    search: string;
    onSearch: (value: string) => void;
    onSelect: (asset: LibraryAsset) => void;
    onClose: () => void;
}> = ({ isOpen, assets, isLoading, error, search, onSearch, onSelect, onClose }) => {
    if (!isOpen) return null;
    return (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6" onClick={onClose}>
            <div className="bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl w-full max-w-6xl max-h-[90vh] overflow-hidden" onClick={(e) => e.stopPropagation()}>
                <div className="p-4 border-b border-gray-800 flex items-center justify-between">
                    <div>
                        <div className="text-sm font-bold text-white">Asset Library</div>
                        <div className="text-xs text-gray-400">Pick an image from recent projects.</div>
                    </div>
                    <button onClick={onClose} className="text-gray-400 hover:text-white text-xl font-bold">&times;</button>
                </div>
                <div className="p-4 border-b border-gray-800 flex items-center gap-3">
                    <input
                        value={search}
                        onChange={(e) => onSearch(e.target.value)}
                        placeholder="Search assets or project names..."
                        className="w-full bg-gray-800 border border-gray-700 rounded-lg p-2 text-sm text-white"
                    />
                    <span className="text-xs text-gray-500 whitespace-nowrap">{assets.length} items</span>
                </div>
                <div className="p-4 overflow-y-auto max-h-[70vh] custom-scrollbar">
                    {isLoading && (
                        <div className="text-sm text-gray-400">Loading assets...</div>
                    )}
                    {error && (
                        <div className="text-sm text-amber-300">{error}</div>
                    )}
                    {!isLoading && !error && assets.length === 0 && (
                        <div className="text-sm text-gray-500">No assets found.</div>
                    )}
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                        {assets.map(asset => (
                            <button
                                key={asset.id}
                                onClick={() => onSelect(asset)}
                                className="bg-gray-800 border border-gray-700 rounded-xl overflow-hidden text-left hover:border-indigo-500/60 transition-colors"
                            >
                                <div className="aspect-video bg-black">
                                    <img src={asset.url} alt={asset.name} className="w-full h-full object-cover" />
                                </div>
                                <div className="p-3">
                                    <div className="text-sm font-semibold text-white truncate">{asset.name}</div>
                                    <div className="text-[10px] text-gray-400 truncate">{asset.projectName}</div>
                                    {asset.detail && (
                                        <div className="text-[10px] text-gray-500 mt-1">{asset.detail}</div>
                                    )}
                                </div>
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
};
