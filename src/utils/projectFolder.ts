/**
 * Whether two project folder paths name the same folder: slashes, a trailing slash and (on a
 * Windows drive path) letter case do not count. Used before saving into a folder, so Save As into
 * the open project's own folder is not mistaken for another project (review 4, L8).
 */
export const sameProjectFolder = (a: string | null | undefined, b: string | null | undefined): boolean => {
    if (!a || !b) return false;
    const norm = (value: string) => {
        const path = value.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '');
        return /^[A-Za-z]:/.test(path) ? path.toLowerCase() : path;
    };
    return norm(a) === norm(b);
};

/** The warning shown before a save would replace the project already saved in `folderPath`. */
export const otherProjectInFolderMessage = (folderPath: string) =>
    `${folderPath} already holds another project. Saving here replaces its project file and overwrites its files that have the same names.`;
