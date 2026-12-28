import React, { useEffect, useState } from 'react';
import { backend } from '../backend/client.ts';

/** Settings → Startup: the folders outside the projects where the app saves without asking (#87). */
const OutputFoldersSettings: React.FC = () => {
    const project = backend().project;
    const [folders, setFolders] = useState<string[]>([]);
    const [error, setError] = useState('');
    useEffect(() => { project?.outputFolders().then(setFolders).catch(() => undefined); }, [project]);
    if (!project || !folders.length) return null;
    const forget = (folder: string) => {
        setError('');
        project.outputFolders({ forget: folder }).then(setFolders).catch(() => setError('The list could not be saved.'));
    };
    return (
        <div className="pk-card" data-automation-id="settings.output-folders">
            <span className="pk-card__title">Folders for results</span>
            <span className="pk-hint">You chose these folders outside your projects, and the app saves in them without asking. After you remove one, it asks again.</span>
            {folders.map((folder) => (
                <div key={folder} className="pk-card__head">
                    <span className="pk-hint break-all">{folder}</span>
                    <button type="button" className="edit-text-btn edit-text-btn--outline" aria-label={`Remove ${folder}`} onClick={() => forget(folder)}>Remove</button>
                </div>
            ))}
            {error && <p className="pk-hint" role="alert" style={{ color: 'var(--app-danger)' }}>{error}</p>}
        </div>
    );
};

export default OutputFoldersSettings;
