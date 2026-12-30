import type { StoryBible } from '../types.ts';
import { projectStore } from '../project/session.ts';
import { settingBlock, settingOf, hasSetting } from '../utils/setting.ts';
import { isRecord } from '../utils/savedLists.ts';
import { hub } from './state.ts';
import { updateBible } from './storyBible.ts';

/** Each action that sends Setting (#245). `prompt:` is followed by the id of a reference. */
export type SettingUse = 'script' | 'shots' | 'extra' | 'rewrite' | 'director' | 'prompts' | 'new-character' | `prompt:${string}`;

export const isSettingLeftOut = (use: SettingUse) => hub.get().settingLeftOut.includes(use);
export const leaveSettingOut = (use: SettingUse, isOut: boolean) =>
    hub.patch({ settingLeftOut: [...hub.now().settingLeftOut.filter((other) => other !== use), ...(isOut ? [use] : [])] });

/**
 * What one request sends of Setting. `done` when it was answered: "leave it out" is for one time, and a try that
 * failed is not that time. `useSetting`: an agent says it itself, and what the user marked for a button stays.
 */
export const openSetting = (use: SettingUse, useSetting?: boolean) => {
    const isOut = useSetting === undefined ? hub.now().settingLeftOut.includes(use) : !useSetting;
    return {
        block: isOut ? '' : settingBlock(projectStore.now().storyBible),
        done: () => { if (isOut && useSetting === undefined) leaveSettingOut(use, false); },
    };
};

export const updateSetting = (changes: NonNullable<StoryBible['setting']>) => {
    const { setting } = projectStore.now().storyBible;
    updateBible({ setting: { ...(isRecord(setting) ? setting : {}), ...changes } });
};

/** For an agent: whether its request took Setting. '' when there is none. */
export const settingNote = (useSetting = true) => {
    const { storyBible } = projectStore.now();
    if (!hasSetting(storyBible)) return '';
    if (settingOf(storyBible).isOff) return ' Setting was not used: the user has it off.';
    return useSetting ? ' Setting was used.' : ' Setting was left out.';
};
