/** How the app finds and measures the files of a sequence (#99). */
import { onHost, type HostFolder } from './hostFolder.ts';
import type { SequenceClip, SequenceSources } from './sequence.ts';
import { backend } from '../backend/client.ts';
import { filePathToUrl, isPlainDiskPath, projectFileUrl, projectRelativePath } from './fileUrl.ts';

export const desktopSequenceSources = (projectFolder: string | null | undefined): SequenceSources => {
  const folderUrl = projectFolder ? projectFileUrl(projectFolder, '') : '';
  return {
    projectPath: (url) => (folderUrl ? projectRelativePath(url, folderUrl) : null),
    look: async ({ path, url, kind }) => {
      const read = backend().project?.mediaFacts;
      if (!read) throw new Error('Exports for other editors need the local server (npm start), which measures the files.');
      return read({ folderPath: projectFolder || '', path, url, kind });
    },
  };
};

/**
 * The address of a clip's file for the editor that opens the export. Files of the project are written from the project's
 * folder as that computer sees it: another drive letter, a network share, or the folder outside a container.
 */
export const clipFileUrl = (projectFolder: string | null | undefined, hostFolder?: string | null, around?: HostFolder | null) => {
  const host = typeof hostFolder === 'string' ? hostFolder.trim() : '';
  // Marks that turn the text around could show another folder than the one it leads to.
  // eslint-disable-next-line no-control-regex
  if (host && (!isPlainDiskPath(host) || host.length > 1000 || host.split(/[\\/]/).includes('..') || /[\u0000-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(host))) throw new Error('The project folder on the editing computer must be a full path, such as D:\\Films\\My Film or /Volumes/Films/My Film.');
  const folder = host || projectFolder;
  return ({ path, url }: Pick<SequenceClip, 'path' | 'url'>) => {
    if (path && folder) return projectFileUrl(folder, path);
    const inside = isPlainDiskPath(url) ? null : projectRelativePath(url, 'file:///');
    const outside = onHost(around, inside ? `/${inside}` : url);
    return outside ? filePathToUrl(outside) : isPlainDiskPath(url) ? filePathToUrl(url) : url;
  };
};
