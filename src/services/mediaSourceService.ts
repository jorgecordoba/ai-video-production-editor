const mediaFileRegistry = new Map<string, File>();

export const registerMediaFile = (mediaId: string, file: File) => {
    mediaFileRegistry.set(mediaId, file);
};
