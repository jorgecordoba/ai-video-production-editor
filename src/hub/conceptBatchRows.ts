import type { ReferenceItem } from '../types.ts';

export const GROUPS: Array<{ type: ReferenceItem['type']; label: string; one: string }> = [
    { type: 'character', label: 'Characters', one: 'Character' },
    { type: 'environment', label: 'Environments', one: 'Environment' },
    { type: 'prop', label: 'Props', one: 'Prop' },
    { type: 'product', label: 'Branding', one: 'Branding' },
];
export type BatchFilter = 'all' | 'attention' | 'chosen' | 'written';
/** The row of the angles of a character, beside the ids of the references. */
export const anglesRow = (id: string) => `angles:${id}`;
