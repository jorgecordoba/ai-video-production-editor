import { ShotCardFields } from './ShotCardFields.tsx';
import type { ShotPrompt } from '../../../types';
import { ApertureIcon, EditIcon } from '../../../components/icons';
import { projectStore } from '../../../project/session.ts';
import { getOutfitLabelsForShot, getWardrobeCandidatesForShot, resolveOutfitSelectionsForShot, resolveShotReferenceImages, updateShotWardrobeSelection } from '../../wardrobe.ts';
import { alignShotToConcept } from '../../conceptMatch.ts';
import { getSessionWriters } from '../../../project/lifecycle/sessionWriters.ts';
import { getDirectorPersonaMeta, getDirectorPersonas, getShowPersonas } from '../../personas.ts';
import { observer } from '../../../state/observer.ts';

/** What a shot says under its frame. */
export const ShotCardBody = observer(function ShotCardBody({ shot }: {
    shot: ShotPrompt;
}) {
    const { references } = projectStore.get();
    const setShotPrompts = getSessionWriters().setShotPrompts;
    const directorPersonaMeta = getDirectorPersonaMeta();
    const directorPersonas = getDirectorPersonas();
    const wardrobeCandidates = getWardrobeCandidatesForShot(shot);
    const outfitLabels = getOutfitLabelsForShot(shot);
    return (
        <div className="p-4 flex-grow flex flex-col">
            <div className="flex justify-between items-start mb-2">
                <h4 className="font-bold text-white text-sm line-clamp-1">Action Description</h4>
                <button
                    onClick={() => setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, isEditing: !s.isEditing } : s))}
                    className={`p-1 rounded hover:bg-gray-700 ${shot.isEditing ? 'text-indigo-400' : 'text-gray-500'}`}
                >
                    <EditIcon className="w-4 h-4" />
                </button>
            </div>
            {getShowPersonas() && (
                <div className="mb-3">
                    <label className="text-[10px] uppercase tracking-wider text-gray-500">Director Persona</label>
                    <select
                        value={shot.directorPersonaOverride || ''}
                        onChange={(e) => {
                            const value = e.target.value || undefined;
                            setShotPrompts(prev => prev.map(s => s.shot === shot.shot ? { ...s, directorPersonaOverride: value } : s));
                        }}
                        className="mt-1 w-full bg-gray-900 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                    >
                        <option value="">Project Default ({directorPersonaMeta.label})</option>
                        {directorPersonas.map((persona) => (
                            <option key={persona.id} value={persona.id}>{persona.label}</option>
                        ))}
                    </select>
                </div>
            )}

            <ShotCardFields shot={shot} />

            {(() => {
                const alignedPreview = alignShotToConcept(shot, references);
                const previewRefs = resolveShotReferenceImages(shot, alignedPreview, resolveOutfitSelectionsForShot(shot, alignedPreview).selections);
                if (previewRefs.length === 0) return null;
                return (
                    <div className="mt-3 flex items-center gap-1.5 flex-wrap" title="Concept references sent with this shot, most important first">
                        <span className="text-[10px] uppercase tracking-wider text-gray-500 mr-0.5">Refs</span>
                        {previewRefs.map((item, index) => (
                            <img
                                key={item.url}
                                src={item.url}
                                alt={item.label}
                                title={`${index + 1}. ${item.label}`}
                                className="w-8 h-8 rounded object-cover border border-gray-700"
                                loading="lazy"
                            />
                        ))}
                    </div>
                );
            })()}
            <div className="mt-3 pt-2 flex flex-wrap gap-1">
                {shot.characters.map((char, i) => (
                    <span key={i} className="text-[10px] px-1.5 py-0.5 bg-purple-500/10 text-purple-300 rounded border border-purple-500/20">{char}</span>
                ))}
                {shot.environment && (
                    <span className="text-[10px] px-1.5 py-0.5 bg-teal-500/10 text-teal-300 rounded border border-teal-500/20">{shot.environment}</span>
                )}
                {shot.products && shot.products.map((prod, i) => (
                    <span key={i} className="text-[10px] px-1.5 py-0.5 bg-pink-500/10 text-pink-300 rounded border border-pink-500/20">{prod}</span>
                ))}
            </div>
            {wardrobeCandidates.length > 0 && (
                <div className="mt-2 p-2 bg-gray-900/60 border border-gray-700 rounded space-y-2">
                    <div className="text-[10px] text-amber-300 uppercase tracking-wider font-bold">
                        Wardrobe Override (Optional)
                    </div>
                    <div className="space-y-1.5">
                        {wardrobeCandidates.map(({ character, outfits, selectedOutfitId, autoOutfitId, autoReason }) => {
                            const effectiveAuto = autoOutfitId ? outfits.find((item) => item.id === autoOutfitId) : null;
                            return (
                                <div key={`${shot.shot}-wardrobe-${character.id}`} className="space-y-1">
                                    <div className="flex items-center gap-2">
                                        <span className="text-[10px] text-gray-300 min-w-[72px]">{character.name}</span>
                                        <select
                                            value={selectedOutfitId || '__auto__'}
                                            onChange={(event) => {
                                                const value = event.target.value;
                                                updateShotWardrobeSelection(
                                                    shot.shot,
                                                    character.id,
                                                    value === '__auto__' ? undefined : value
                                                );
                                            }}
                                            className="flex-1 bg-gray-800 text-white text-[10px] p-1.5 rounded border border-gray-600 focus:border-amber-500"
                                        >
                                            <option value="__auto__">
                                                {effectiveAuto ? `Auto (${effectiveAuto.name})` : 'Auto'}
                                            </option>
                                            {outfits.map((outfit) => (
                                                <option key={`${shot.shot}-${character.id}-${outfit.id}`} value={outfit.id}>
                                                    {outfit.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    {!selectedOutfitId && autoReason && (
                                        <div className="pl-[80px] text-[9px] text-amber-200/90">
                                            {autoReason}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
            {outfitLabels.length > 0 && (
                <div className="mt-2 text-[10px] text-amber-300 uppercase tracking-wider font-bold">
                    Wardrobe: <span className="text-gray-200 font-semibold normal-case tracking-normal">{outfitLabels.join(' · ')}</span>
                </div>
            )}

            {/* Cinematography Score Badge */}
            {shot.cinematographyCritique && (
                <div className="mt-3 p-2 bg-gray-900 rounded border border-gray-700">
                    <div className="flex items-center gap-2 mb-1">
                        <ApertureIcon className="w-3 h-3 text-indigo-400" />
                        <span className="text-[10px] font-bold text-gray-300 uppercase">Cinematography Score</span>
                    </div>
                    <div className="flex gap-1 h-1 bg-gray-700 rounded-full overflow-hidden">
                        <div className="bg-indigo-500 h-full" style={{ width: `${(shot.cinematographyCritique.lightingScore * 10)}%` }} title="Lighting"></div>
                        <div className="bg-teal-500 h-full" style={{ width: `${(shot.cinematographyCritique.compositionScore * 10)}%` }} title="Composition"></div>
                    </div>
                </div>
            )}
        </div>
    );
});
