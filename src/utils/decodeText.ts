/** UTF-8, or UTF-16 with its mark; any other text is taken for that of an older Windows program, not filled with "\ufffd". */
export const decodeText = (bytes: Uint8Array): string => {
    const mark = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
    if (mark) return new TextDecoder(mark).decode(bytes);
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder('windows-1252').decode(bytes);
    }
};
