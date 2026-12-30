import { fileToBase64 } from '../utils/helpers';
import { imageUploadProblem } from '../utils/libraryImages.ts';
import { setError } from './status.ts';

/** A picked image as an address the project can keep, or null after saying why it cannot be used. */
export const imageDataUrl = async (file: File): Promise<string | null> => {
    const refused = imageUploadProblem(file);
    if (refused) { setError(`${refused}.`); return null; }
    return `data:${file.type};base64,${await fileToBase64(file)}`;
};

export const imageDataUrls = async (files: FileList) => (await Promise.all(Array.from(files).map(imageDataUrl))).filter((url): url is string => Boolean(url));
