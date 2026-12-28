import { fileToBase64 } from '../../../utils/helpers';

/** A picked image as an address the project can keep. */
export const fileToDataUrl = async (file: File) => `data:${file.type || 'image/png'};base64,${await fileToBase64(file)}`;
