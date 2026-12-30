import { useEffect, useId, useRef, useState } from 'react';
import { MagicWandIcon } from '../../components/icons';
import { observer } from '../../state/observer.ts';
import { fileToBase64 } from '../../utils/helpers';
import { imageUploadProblem } from '../../utils/libraryImages.ts';
import { imagePriceTitle } from '../../utils/imagePrices';
import { addCharacter, generateCharacterImage } from '../newCharacter.ts';
import { UsesSetting } from './UsesSetting.tsx';
import { isSettingLeftOut, leaveSettingOut, openSetting } from '../setting.ts';
import { getWriter, reasonOf, writeReferenceDetails } from '../promptWriting.ts';
import { projectImagePrice } from '../referenceModels.ts';
import { hub, setNewCharacterOpen } from '../state.ts';
import { BaseAgeField } from './characterSheet/BaseAgeField.tsx';
import { CharacterTypeSwitch } from './characterSheet/CharacterTypeSwitch.tsx';
import { HubWindow } from './HubWindow.tsx';
import { NotWrittenRow, WritingRow } from './WritingRow.tsx';

const close = () => setNewCharacterOpen(false);

/** A character from an idea or from a photo. It is in the project once it is saved, not before. */
export const NewCharacterWindow = observer(function NewCharacterWindow() {
    const id = useId();
    const { referenceImageModel, referenceAspectRatio } = hub.get();
    const price = projectImagePrice(referenceImageModel, referenceAspectRatio, 0);
    const [fromPhoto, setFromPhoto] = useState(false);
    const [photo, setPhoto] = useState<string>();
    const [problem, setProblem] = useState('');
    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [prompt, setPrompt] = useState('');
    const [isCreature, setIsCreature] = useState<boolean>();
    const [baseAge, setBaseAge] = useState<number>();
    const [writing, setWriting] = useState<{ by: string; startedAt: number }>();
    const [writingProblem, setWritingProblem] = useState('');
    const stop = useRef<AbortController>();
    // "Leave it out" was for this character.
    useEffect(() => () => { stop.current?.abort(); leaveSettingOut('new-character', false); }, []);

    const texts = { name, description, prompt };
    const hasText = Boolean(name.trim() || description.trim() || prompt.trim());
    const canSave = fromPhoto ? Boolean(photo) : hasText;
    const isTouched = hasText || Boolean(photo);

    const readPhoto = async (file: File | undefined) => {
        if (!file) return;
        setProblem('');
        const refused = imageUploadProblem(file);
        if (refused) { setProblem(`${refused}.`); return; }
        try {
            setPhoto(`data:${file.type};base64,${await fileToBase64(file)}`);
        } catch {
            setProblem('The image could not be read.');
        }
    };
    const stopWriting = () => { stop.current?.abort(); setWriting(undefined); };
    const write = async () => {
        const own = new AbortController();
        stop.current = own;
        setWritingProblem('');
        const setting = openSetting('new-character');
        setWriting({ by: getWriter().by, startedAt: Date.now() });
        try {
            const written = await writeReferenceDetails({ type: 'character', name, description }, own.signal, undefined, setting.block);
            setting.done();
            // What was typed meanwhile stays.
            if (!own.signal.aborted) setPrompt((now) => (now === prompt ? written.prompt : now));
        } catch (error) {
            if (!own.signal.aborted) setWritingProblem(`The prompt was not written. ${reasonOf(error)}`);
        } finally {
            if (stop.current === own) setWriting(undefined);
        }
    };
    const save = () => {
        const added = addCharacter({ ...texts, isCreature, baseAge, ...(fromPhoto ? { photo, prompt: '' } : {}) });
        close();
        return added;
    };
    const saveAndGenerate = () => {
        const isOut = isSettingLeftOut('new-character');
        const id = save();
        // AI writes its prompt first, when it has none.
        if (isOut && !prompt.trim()) leaveSettingOut(`prompt:${id}`, true);
        void generateCharacterImage(id, name.trim() || 'New character');
    };
    return (
        <HubWindow label="New character" className="max-w-xl" onEscape={() => { if (!isTouched || window.confirm('Discard this new character?')) close(); }}>
            <div className="app-modal-header p-4 flex items-center justify-between">
                <div>
                    <h2 className="text-lg font-bold">New character</h2>
                    <p className="pk-hint">Start from an idea or from a photo you have.</p>
                </div>
                <button type="button" onClick={close} className="text-gray-400 hover:text-white text-xl font-bold" aria-label="Close">&times;</button>
            </div>
            <div className="pk-stack char-form char-new">
                <div className="pk-seg char-new__start" role="group" aria-label="Start from" style={{ gridTemplateColumns: '1fr 1fr' }}>
                    <button type="button" aria-pressed={!fromPhoto} onClick={() => setFromPhoto(false)}>From an idea</button>
                    <button type="button" aria-pressed={fromPhoto} onClick={() => { stopWriting(); setFromPhoto(true); }}>From a photo</button>
                </div>
                {fromPhoto && (
                    <label className={`char-new__photo ${photo ? '' : 'is-empty'}`}>
                        {photo ? <img src={photo} alt="The photo" /> : null}
                        <span className="edit-text-btn edit-text-btn--outline">{photo ? 'Choose another photo' : 'Choose a photo'}</span>
                        {!photo && <span className="pk-hint">PNG, JPEG or WebP, up to 20 MB. It becomes the main image.</span>}
                        <input type="file" accept="image/*" className="sr-only" aria-label="Photo" onChange={(event) => { const picked = event.target.files?.[0]; event.target.value = ''; void readPhoto(picked); }} />
                    </label>
                )}
                {problem && <div className="pk-alert pk-alert--danger" role="alert">{problem}</div>}
                <label className="pk-field">
                    <span>Name</span>
                    <input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Tomas" className="app-input" />
                </label>
                <label className="pk-field">
                    <span>Brief description</span>
                    <textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Who they are and what they look like" rows={2} className="app-textarea" />
                </label>
                <div className="char-form__pairs">
                    <CharacterTypeSwitch character={{ ...texts, isCreature, tags: [] }} onPick={setIsCreature} />
                    <BaseAgeField label="Age (optional)" age={baseAge} onPick={setBaseAge} hint="Without an age, or under 18, always made fully dressed" />
                </div>
                {!fromPhoto && (
                    <div className="prompt-field">
                        <div className="prompt-field__head">
                            <label htmlFor={id}>Image prompt (optional)</label>
                            <button type="button" className="edit-text-btn edit-text-btn--outline" disabled={Boolean(writing) || !(name.trim() || description.trim())} onClick={() => void write()}>Write with AI</button>
                            <UsesSetting use="new-character" />
                        </div>
                        <textarea id={id} rows={4} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Empty: AI writes it from the description when you generate" />
                        {writing && <WritingRow what="the prompt" by={writing.by} startedAt={writing.startedAt} onCancel={stopWriting} stopLabel="Stop" />}
                        {writingProblem && <NotWrittenRow message={writingProblem} onRetry={() => void write()} onClose={() => setWritingProblem('')} />}
                    </div>
                )}
            </div>
            <div className="char-new__foot">
                <button type="button" className="app-button app-secondary" onClick={close}>Cancel</button>
                {fromPhoto ? (
                    <button type="button" className="app-button app-primary" disabled={!canSave} onClick={save}>Create</button>
                ) : (
                    <>
                        <button type="button" className="app-button app-secondary" disabled={!canSave} onClick={save}>Save without an image</button>
                        <button type="button" className="app-button app-primary" disabled={!canSave} title={imagePriceTitle(price)} onClick={saveAndGenerate}>
                            <MagicWandIcon className="w-4 h-4" /> Create and generate{price?.usd ? ` (${price.label})` : ''}
                        </button>
                    </>
                )}
            </div>
        </HubWindow>
    );
});
