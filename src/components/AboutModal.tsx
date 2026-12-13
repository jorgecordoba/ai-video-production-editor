import React from 'react';
import { User } from '../types';
import { UserCircleIcon, InfoIcon, DownloadIcon } from './icons';

interface AboutModalProps {
  user: User;
  onClose: () => void;
}

const AboutModal: React.FC<AboutModalProps> = ({ user, onClose }) => {
  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-[80]">
      <div className="app-modal w-full max-w-md flex flex-col overflow-hidden">
        <header className="flex justify-between items-center p-6 app-modal-header">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-sky-500/20 rounded-lg">
              <InfoIcon className="w-6 h-6 text-sky-300" />
            </div>
            <div>
              <h2 className="text-xl font-bold">About Software</h2>
              <p className="text-xs app-muted">AI Video Studio</p>
            </div>
          </div>
          <button onClick={onClose} className="app-muted hover:text-white">
            &times;
          </button>
        </header>

        <div className="p-6 space-y-6">
          <div className="app-card p-4 space-y-2 text-xs">
            <p>
              <span className="font-bold">AI Video Studio</span> is based on{' '}
              <a href="https://github.com/LudwigKienle/ai-video-production-editor" target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline">AI Video Production Editor</a>{' '}
              by Ludwig Maximillian Kienle. It is an independent fork, not the official release.
            </p>
            <p className="app-muted">
              Free software under the GNU General Public License, version 3 or later. You can use, change and share it under that license.
            </p>
          </div>

          <div className="bg-sky-500/10 rounded-lg p-4 border border-sky-400/30">
            <h3 className="text-sm font-bold mb-2 flex items-center gap-2">
              <DownloadIcon className="w-4 h-4 text-sky-300" /> Updates
            </h3>
            <p className="text-xs app-muted mb-4">
              New versions of AI Video Studio are published on the fork's releases page.
            </p>
            <a
              href="https://github.com/jorgecordoba/ai-video-production-editor/releases/latest"
              target="_blank"
              rel="noopener noreferrer"
              className="block w-full app-button app-primary text-center text-xs"
            >
              Check for Updates
            </a>
          </div>

          <div className="flex items-center gap-3 pt-4 border-t app-divider">
            <UserCircleIcon className="w-8 h-8 text-gray-500" />
            <div>
              <p className="text-sm font-bold">Signed in as</p>
              <p className="text-xs app-muted">
                {user.name} ({user.email})
              </p>
            </div>
          </div>
        </div>

        <div className="bg-black/20 p-4 text-center text-[10px] app-muted">
          AI Video Studio · based on AI Video Production Editor © 2026 Ludwig Maximillian Kienle · GPL-3.0-or-later
        </div>
      </div>
    </div>
  );
};

export default AboutModal;
