import type { DirectorPersona } from '../types.ts';

export const BASE_DIRECTOR_PERSONAS: DirectorPersona[] = [
    { id: 'none', label: 'None', summary: 'No director persona applied.', prompt: '' },
    {
        id: 'large-format-realist',
        label: 'Large-Format Realist',
        summary: 'Large-format realism, practical lighting, tense pacing.',
        prompt: 'large-format cinematic realism, practical lighting, grounded scale, tense pacing, precise blocking',
    },
    {
        id: 'kinetic-dialogue',
        label: 'Kinetic Dialogue',
        summary: 'Bold color, long takes, punchy closeups.',
        prompt: 'bold color, stylized dialogue energy, long takes, punchy closeups, low-angle wides',
    },
    {
        id: 'symmetric-pastel',
        label: 'Symmetric Pastel',
        summary: 'Symmetry, pastel palette, precise blocking.',
        prompt: 'symmetrical framing, centered compositions, pastel palette, precise blocking, deadpan tone',
    },
    {
        id: 'classic-suspense',
        label: 'Classic Suspense',
        summary: 'Suspense, dramatic shadows, slow push-ins.',
        prompt: 'suspenseful staging, dramatic shadows, slow push-ins, voyeuristic framing, restrained camera',
    },
    {
        id: 'warm-adventure',
        label: 'Warm Adventure',
        summary: 'Warm backlight, emotional reactions, dynamic blocking.',
        prompt: 'warm backlight, emotional reaction shots, dynamic blocking, gentle dolly moves, classic adventure tone',
    },
    {
        id: 'lucas',
        label: 'George Lucas',
        summary: 'Epic sci-fi scale, heroic framing.',
        prompt: 'clean sci-fi aesthetic, heroic framing, epic scale, high-contrast silhouettes, adventurous tone',
    },
    {
        id: 'custom',
        label: 'Custom',
        summary: 'Write your own director-style prompt.',
        prompt: '',
    },
];

export const buildDirectorPersonaPrompt = (personas: DirectorPersona[], id?: string, customPrompt?: string) => {
    const persona = personas.find((item) => item.id === id);
    if (!persona || persona.id === 'none') return '';
    if (persona.id === 'custom') return (customPrompt || '').trim();
    return persona.prompt;
};

export const normalizePersonaId = (value?: string) =>
value?.trim().toLowerCase().replace(/\s+/g, '_').replace(/-+/g, '_') || '';

export const normalizeCustomPersonas = (value: any): DirectorPersona[] => {
    const rawList = Array.isArray(value) ? value : value ? [value] : [];
    const result: DirectorPersona[] = [];
    rawList.forEach((item) => {
        if (!item || typeof item !== 'object') return;
        const label = String(item.label || item.name || '').trim();
        const prompt = String(item.prompt || '').trim();
        if (!label || !prompt) return;
        const id = normalizePersonaId(item.id || label);
        if (!id || id === 'none' || id === 'custom') return;
        result.push({
            id,
            label,
            summary: String(item.summary || 'Custom persona').trim(),
            prompt,
        });
    });
    return result;
};
