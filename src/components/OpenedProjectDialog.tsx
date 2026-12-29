import React from 'react';
import { showable } from '../utils/showable';

interface OpenedProjectDialogProps {
    title: string;
    children: React.ReactNode;
    items: string[];
    /** The choice that changes nothing: it has the focus. */
    safe: { label: string; onClick: () => void };
    accept: { label: string; onClick: () => void };
    /** Leaves the question for later. */
    later?: { label: string; onClick: () => void };
}

/** A question about something the project just opened brings with it: outside files, a cloud link (#78). */
export const OpenedProjectDialog: React.FC<OpenedProjectDialogProps> = ({ title, children, items, safe, accept, later }) => (
    <div className="studio-workspace fixed inset-0 z-[320] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-labelledby="opened-project-title">
        <div className="bg-[#121212] w-full max-w-2xl max-h-[85vh] rounded-2xl border border-gray-800 flex flex-col shadow-2xl overflow-hidden">
            <div className="p-6 border-b border-gray-800">
                <h2 id="opened-project-title" className="text-lg font-semibold text-white">{title}</h2>
                <div className="text-sm text-gray-400 mt-1">{children}</div>
            </div>
            <ul className="p-6 overflow-y-auto space-y-2 text-xs text-gray-300">
                {items.map((item) => <li key={item} className="rounded-lg border border-gray-800 p-3 break-all">{showable(item)}</li>)}
            </ul>
            <div className="p-6 border-t border-gray-800 flex flex-wrap justify-end gap-2">
                {later && <button type="button" onClick={later.onClick} className="mr-auto px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-gray-200">{later.label}</button>}
                <button type="button" onClick={accept.onClick} className="px-4 py-2 rounded-lg border border-gray-700 text-sm text-gray-200 hover:bg-gray-800">{accept.label}</button>
                <button type="button" autoFocus onClick={safe.onClick} className="px-4 py-2 rounded-lg bg-white text-black text-sm font-semibold hover:bg-gray-200">{safe.label}</button>
            </div>
        </div>
    </div>
);
