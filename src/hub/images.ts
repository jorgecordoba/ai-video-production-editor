import { readableToSend } from '../utils/outsideFiles.ts';
import type { MediaItem, ReferenceItem } from '../types';
import type { AspectRatioOption } from './types.ts';
import { getCinemascopeRatio } from './prompts/style.ts';

export const cropImageToAspectRatio = async (url: string, targetRatio: number): Promise<string> => {
    readableToSend(url);
    try {
        const response = await fetch(url);
        const blob = await response.blob();
        const bitmap = await createImageBitmap(blob);
        const srcWidth = bitmap.width;
        const srcHeight = bitmap.height;
        const srcRatio = srcWidth / srcHeight;

        if (Math.abs(srcRatio - targetRatio) < 0.01) {
            bitmap.close();
            return url;
        }

        let cropWidth = srcWidth;
        let cropHeight = srcHeight;
        let sx = 0;
        let sy = 0;

        if (srcRatio > targetRatio) {
            cropWidth = Math.round(srcHeight * targetRatio);
            sx = Math.round((srcWidth - cropWidth) / 2);
        } else {
            cropHeight = Math.round(srcWidth / targetRatio);
            sy = Math.round((srcHeight - cropHeight) / 2);
        }

        const canvas = document.createElement('canvas');
        canvas.width = cropWidth;
        canvas.height = cropHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            bitmap.close();
            return url;
        }
        ctx.drawImage(bitmap, sx, sy, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
        bitmap.close();

        const croppedBlob = await new Promise<Blob>((resolve) => {
            canvas.toBlob((result) => resolve(result || blob), blob.type || 'image/jpeg', 0.95);
        });
        return URL.createObjectURL(croppedBlob);
    } catch (error) {
        console.warn('Aspect ratio crop failed, using original image.', error);
        return url;
    }
};

export const applyCinemascopeCrop = async (media: MediaItem, aspectRatio: AspectRatioOption): Promise<MediaItem> => {
    const targetRatio = getCinemascopeRatio(aspectRatio);
    if (!targetRatio) return media;
    const croppedUrl = await cropImageToAspectRatio(media.url, targetRatio);
    return { ...media, url: croppedUrl };
};

/** For images the project file keeps as they are (Marketing, sheets, creatures): a blob: address is dead after a restart. */
export const convertBlobUrlToDataUrl = async (url: string) => {
    if (!url.startsWith('blob:')) return url;
    try {
        const response = await fetch(url);
        const blob = await response.blob();
        return await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || url));
            reader.onerror = () => resolve(url);
            reader.readAsDataURL(blob);
        });
    } catch {
        return url;
    }
};

export const stabilizeReferenceImageUrl = async (reference: ReferenceItem, url: string) => {
    if (reference.type !== 'product') return url;
    return convertBlobUrlToDataUrl(url);
};
