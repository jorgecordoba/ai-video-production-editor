import { useId, useState } from 'react';
import { HelpTip } from '../../../components/HelpTip.tsx';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { hasSetting, SETTING_FIELDS, SETTING_LIMITS, settingOf, settingText } from '../../../utils/setting.ts';
import { DraftTextarea } from '../../components/DraftField.tsx';
import { updateSetting } from '../../setting.ts';
import { SettingHelp } from './SettingHelp.tsx';

/** When and where the film happens, and what is always true in it (#245). It took the place of the World step. */
export const SettingSection = observer(function SettingSection() {
    const id = useId();
    /** The text that the questions start from; null while they are closed. */
    const [helpFrom, setHelpFrom] = useState<string | null>(null);
    const { storyBible } = projectStore.get();
    const { isOff } = settingOf(storyBible);
    return (
        <section className="setting-box" aria-labelledby={`${id}-title`} data-testid="setting">
            <div className="setting-box__head">
                <span className="help-pair">
                    <h4 id={`${id}-title`} className="text-xs font-bold text-gray-400 uppercase tracking-wider">Setting</h4>
                    <HelpTip about="Setting">
                        <p>AI reads this when it writes the script, the shots and the prompts of characters, places and props.</p>
                        <p>The script and your descriptions win. Images already made do not change.</p>
                    </HelpTip>
                </span>
                {isOff && <span className="pk-chip">Not sent</span>}
            </div>
            <label className="pk-switch">
                <span>Use when AI writes</span>
                <input type="checkbox" checked={!isOff} onChange={(event) => updateSetting({ isOff: !event.target.checked })} />
            </label>
            {SETTING_FIELDS.map(({ id: field, label, placeholder, rows }) => (
                <div key={field} className="pk-field">
                    <label htmlFor={`${id}-${field}`} className="setting-box__label">{label}</label>
                    <DraftTextarea id={`${id}-${field}`} value={settingText(storyBible, field)} onCommit={(text) => updateSetting({ [field]: text })}
                        maxLength={SETTING_LIMITS[field]} rows={rows} placeholder={placeholder} className="app-textarea" aria-describedby={`${id}-${field}-count`} />
                    <div className="setting-box__under">
                        {field === 'always' && <button type="button" className="edit-text-btn edit-text-btn--outline" aria-haspopup="dialog" onClick={() => setHelpFrom(settingOf(projectStore.now().storyBible).always)}>Help me describe it…</button>}
                        <span id={`${id}-${field}-count`} className="setting-box__count">{settingText(storyBible, field).length} of {SETTING_LIMITS[field]}</span>
                    </div>
                </div>
            ))}
            {!hasSetting(storyBible) && <p className="pk-hint">Empty: nothing is sent.</p>}
            {helpFrom !== null && <SettingHelp before={helpFrom} onClose={() => setHelpFrom(null)} />}
        </section>
    );
});
