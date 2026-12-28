import type { StoryBible } from '../types';
import { setStoryBible } from '../project/session.ts';

// Helpers
export const updateBible = (updates: Partial<StoryBible>) =>
        setStoryBible(prev => ({ ...prev, ...updates }));
