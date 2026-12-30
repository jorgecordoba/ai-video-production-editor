import { HelpTip } from '../../components/HelpTip.tsx';
import { projectStore } from '../../project/session.ts';
import { observer } from '../../state/observer.ts';
import { settingBlock } from '../../utils/setting.ts';
import { isSettingLeftOut, leaveSettingOut, type SettingUse } from '../setting.ts';

/** Beside each button that sends Setting to an AI (#245): the exact text, and a way to leave it out of the next request. */
export const UsesSetting = observer(function UsesSetting({ use }: { use: SettingUse }) {
    const block = settingBlock(projectStore.get().storyBible);
    if (!block) return null;
    const isOut = isSettingLeftOut(use);
    return (
        <HelpTip about="Setting" title={isOut ? 'Not sent this time' : 'Sent with this request'} trigger={isOut ? 'Setting left out' : 'Uses Setting'}>
            <pre className={`setting-sent ${isOut ? 'setting-sent--out' : ''}`} tabIndex={0} aria-label="The text that is sent">{block}</pre>
            <label className="setting-out"><input type="checkbox" checked={isOut} onChange={(event) => leaveSettingOut(use, event.target.checked)} /> Leave it out this time</label>
            <p className="pk-hint">Change it, or switch it off for good, in Script › Setting.</p>
        </HelpTip>
    );
});
