import { useId, useState } from 'react';
import { projectStore } from '../../../project/session.ts';
import { SETTING_LIMITS, settingOf } from '../../../utils/setting.ts';
import { readSettingAnswers, SETTING_TOPICS, writeSettingAnswers } from '../../../utils/settingGuide.ts';
import { HubWindow } from '../../components/HubWindow.tsx';
import { updateSetting } from '../../setting.ts';

/** Six questions, none of them compulsory, that write "Always true on screen" (#252). No AI: the text is what is typed. */
export const SettingHelp = ({ before, onClose }: { /** The text when it was opened. */ before: string; onClose: () => void }) => {
    const id = useId();
    const [first] = useState(() => readSettingAnswers(before));
    const [answers, setAnswers] = useState(first);
    const text = writeSettingAnswers(answers);
    const over = text.length - SETTING_LIMITS.always;
    const isChanged = text !== writeSettingAnswers(first);
    const close = () => { if (!isChanged || window.confirm('Discard what you wrote here?')) onClose(); };
    const save = () => {
        // An agent can write it while this is open.
        if (settingOf(projectStore.now().storyBible).always !== before && !window.confirm('“Always true on screen” changed while this window was open. Replace it with this text?')) return;
        updateSetting({ always: text });
        onClose();
    };
    return (
        <HubWindow label="Describe the setting" className="max-w-4xl" onEscape={close}>
            <div className="app-modal-header p-4 flex items-start justify-between gap-3">
                <div>
                    <h2 className="text-lg font-bold">Describe the setting</h2>
                    <p className="pk-hint">Fills “Always true on screen”. Answer only what matters in your film. A real place and year that everybody knows needs little; an invented world needs more.</p>
                </div>
                <button type="button" className="edit-icon-btn" aria-label="Close" onClick={close}>×</button>
            </div>
            <div className="setting-help">
                <div className="pk-stack setting-window setting-help__questions">
                    {first.rest && (
                        <div className="pk-field">
                            <label htmlFor={`${id}-rest`} className="setting-box__label">Already written</label>
                            <p id={`${id}-rest-hint`} className="pk-hint">Kept from “Always true on screen”. Change or clear it if you move it to the questions below.</p>
                            <textarea id={`${id}-rest`} aria-describedby={`${id}-rest-hint`} className="app-textarea" rows={3} value={answers.rest} onChange={(event) => setAnswers({ ...answers, rest: event.target.value })} />
                        </div>
                    )}
                    {SETTING_TOPICS.map(({ id: topic, label, question, example }) => (
                        <div key={topic} className="pk-field">
                            <label htmlFor={`${id}-${topic}`} className="setting-box__label">{label}</label>
                            <p id={`${id}-${topic}-question`} className="pk-hint">{question}</p>
                            <textarea id={`${id}-${topic}`} className="app-textarea" rows={2} value={answers[topic]} placeholder={example} aria-describedby={`${id}-${topic}-question`}
                                onChange={(event) => setAnswers({ ...answers, [topic]: event.target.value })} />
                        </div>
                    ))}
                </div>
                <section className="setting-help__preview" aria-labelledby={`${id}-saved`}>
                    <h3 id={`${id}-saved`} className="setting-box__label">What will be saved</h3>
                    {text ? <pre className="setting-sent" tabIndex={0} aria-labelledby={`${id}-saved`}>{text}</pre> : <p className="pk-hint">Nothing yet.</p>}
                </section>
            </div>
            <div className="char-new__foot">
                <span className={`setting-help__count ${over > 0 ? 'setting-help__count--over' : ''}`}>{text.length} of {SETTING_LIMITS.always}<span role="status">{over > 0 && ` · ${over} too many`}</span></span>
                <button type="button" className="app-button app-secondary" onClick={close}>Cancel</button>
                <button type="button" className="app-button app-primary" disabled={over > 0 || !isChanged} onClick={save}>Save in Setting</button>
            </div>
        </HubWindow>
    );
};
