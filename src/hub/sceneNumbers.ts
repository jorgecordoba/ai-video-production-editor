

export const parseSceneListInput = (input: string, maxSceneNumber: number) => {
    const tokens = input
        .split(/[\s,;]+/)
        .map((token) => token.trim())
        .filter(Boolean);
    const sceneNumbers: number[] = [];
    const invalidTokens: string[] = [];
    const outOfRange: number[] = [];

    tokens.forEach((token) => {
        const rangeMatch = token.match(/^(\d+)-(\d+)$/);
        if (rangeMatch) {
            const rawStart = Number.parseInt(rangeMatch[1], 10);
            const rawEnd = Number.parseInt(rangeMatch[2], 10);
            const start = Math.min(rawStart, rawEnd);
            const end = Math.max(rawStart, rawEnd);
            if (!Number.isFinite(start) || !Number.isFinite(end) || start <= 0 || end <= 0) {
                invalidTokens.push(token);
                return;
            }
            // A range can be written in a project by anybody: the numbers that no scene has are not counted one by one (#278).
            if (end > maxSceneNumber) outOfRange.push(end);
            for (let value = start; value <= Math.min(end, maxSceneNumber); value += 1) sceneNumbers.push(value);
            return;
        }

        if (/^\d+$/.test(token)) {
            const value = Number.parseInt(token, 10);
            if (!Number.isFinite(value) || value <= 0) {
                invalidTokens.push(token);
            } else if (value > maxSceneNumber) {
                outOfRange.push(value);
            } else {
                sceneNumbers.push(value);
            }
            return;
        }

        invalidTokens.push(token);
    });

    return {
        sceneNumbers: Array.from(new Set(sceneNumbers)).sort((a, b) => a - b),
        invalidTokens,
        outOfRange: Array.from(new Set(outOfRange)).sort((a, b) => a - b),
    };
};

export const formatSceneNumberRanges = (sceneNumbers: number[]) => {
    if (sceneNumbers.length === 0) return '';
    const sorted = Array.from(new Set(sceneNumbers)).sort((a, b) => a - b);
    const parts: string[] = [];
    let start = sorted[0];
    let end = sorted[0];

    for (let i = 1; i < sorted.length; i += 1) {
        const value = sorted[i];
        if (value === end + 1) {
            end = value;
            continue;
        }
        parts.push(start === end ? `${start}` : `${start}-${end}`);
        start = value;
        end = value;
    }
    parts.push(start === end ? `${start}` : `${start}-${end}`);

    return parts.join(', ');
};
