import { isSceneHeading, type ScriptSceneBlock } from '../../utils/directorScenes.ts';

const normalizeHeading = (line: string) => line.trim().replace(/\s+/g, ' ').toUpperCase();

/** True when the block came from a real scene heading, not the "whole script is scene 1" fallback. */
export const blockHasHeading = (block: ScriptSceneBlock) => {
    const firstLine = block.text.split('\n').find((line) => line.trim()) || '';
    return isSceneHeading(firstLine);
};

/** The scene text without a leading line that repeats the slugline, keeping the rest exactly as written. */
export const sceneBodyWithoutSlugline = (slugline: string, text: string) => {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    const first = lines.findIndex((line) => line.trim());
    if (first === -1) return '';
    if (normalizeHeading(lines[first]) !== normalizeHeading(slugline)) return lines.slice(first).join('\n').replace(/\s+$/, '');
    const rest = lines.slice(first + 1);
    while (rest.length > 0 && !rest[0].trim()) rest.shift();
    return rest.join('\n').replace(/\s+$/, '');
};
