import { hub, setConceptBrandingSubtab, setConceptCharacterSubtab, setConceptEntityTab, setConceptEnvironmentSubtab, setConceptPropSubtab } from '../../state.ts';
import { observer } from '../../../state/observer.ts';

/** What the page shows and which references. */
export const ConceptTabs = observer(function ConceptTabs() {
    const { conceptEntityTab, conceptCharacterSubtab, conceptEnvironmentSubtab, conceptPropSubtab, conceptBrandingSubtab } = hub.get();
    return (
        <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] uppercase tracking-wide text-gray-500">Concept Areas</span>
                <button
                    type="button"
                    onClick={() => setConceptEntityTab('characters')}
                    className={`text-xs px-3 py-1.5 rounded border ${conceptEntityTab === 'characters' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                >
                    Characters
                </button>
                <button
                    type="button"
                    onClick={() => setConceptEntityTab('environments')}
                    className={`text-xs px-3 py-1.5 rounded border ${conceptEntityTab === 'environments' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                >
                    Environments
                </button>
                <button
                    type="button"
                    onClick={() => setConceptEntityTab('props')}
                    className={`text-xs px-3 py-1.5 rounded border ${conceptEntityTab === 'props' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                >
                    Props
                </button>
                <button
                    type="button"
                    onClick={() => setConceptEntityTab('branding')}
                    className={`text-xs px-3 py-1.5 rounded border ${conceptEntityTab === 'branding' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                >
                    Branding
                </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] uppercase tracking-wide text-gray-500">Tab</span>
                {conceptEntityTab === 'characters' && (
                    <>
                        <button
                            type="button"
                            onClick={() => setConceptCharacterSubtab('base_ref')}
                            className={`text-xs px-3 py-1.5 rounded border ${conceptCharacterSubtab === 'base_ref' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                        >
                            Base Ref
                        </button>
                        <button
                            type="button"
                            onClick={() => setConceptCharacterSubtab('angles')}
                            className={`text-xs px-3 py-1.5 rounded border ${conceptCharacterSubtab === 'angles' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                        >
                            Angles
                        </button>
                        <button
                            type="button"
                            onClick={() => setConceptCharacterSubtab('outfits')}
                            className={`text-xs px-3 py-1.5 rounded border ${conceptCharacterSubtab === 'outfits' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                        >
                            Outfits
                        </button>
                        <button
                            type="button"
                            onClick={() => setConceptCharacterSubtab('ages')}
                            className={`text-xs px-3 py-1.5 rounded border ${conceptCharacterSubtab === 'ages' ? 'bg-indigo-600/80 text-white border-indigo-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                        >
                            Ages
                        </button>
                    </>
                )}
                {conceptEntityTab === 'environments' && (
                    <>
                        <button
                            type="button"
                            onClick={() => setConceptEnvironmentSubtab('base_ref')}
                            className={`text-xs px-3 py-1.5 rounded border ${conceptEnvironmentSubtab === 'base_ref' ? 'bg-teal-600/80 text-white border-teal-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                        >
                            Base Ref
                        </button>
                        <button
                            type="button"
                            onClick={() => setConceptEnvironmentSubtab('angles')}
                            className={`text-xs px-3 py-1.5 rounded border ${conceptEnvironmentSubtab === 'angles' ? 'bg-teal-600/80 text-white border-teal-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                        >
                            Angles
                        </button>
                        <button
                            type="button"
                            onClick={() => setConceptEnvironmentSubtab('time_of_day')}
                            className={`text-xs px-3 py-1.5 rounded border ${conceptEnvironmentSubtab === 'time_of_day' ? 'bg-teal-600/80 text-white border-teal-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                        >
                            Time of Day
                        </button>
                    </>
                )}
                {conceptEntityTab === 'props' && (
                    <>
                        <button
                            type="button"
                            onClick={() => setConceptPropSubtab('base_ref')}
                            className={`text-xs px-3 py-1.5 rounded border ${conceptPropSubtab === 'base_ref' ? 'bg-amber-600/80 text-white border-amber-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                        >
                            Base Ref
                        </button>
                        <button
                            type="button"
                            onClick={() => setConceptPropSubtab('angles')}
                            className={`text-xs px-3 py-1.5 rounded border ${conceptPropSubtab === 'angles' ? 'bg-amber-600/80 text-white border-amber-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                        >
                            Angles
                        </button>
                        <button
                            type="button"
                            onClick={() => setConceptPropSubtab('state')}
                            className={`text-xs px-3 py-1.5 rounded border ${conceptPropSubtab === 'state' ? 'bg-amber-600/80 text-white border-amber-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                        >
                            State
                        </button>
                    </>
                )}
                {conceptEntityTab === 'branding' && (
                    <>
                        <button
                            type="button"
                            onClick={() => setConceptBrandingSubtab('base_ref')}
                            className={`text-xs px-3 py-1.5 rounded border ${conceptBrandingSubtab === 'base_ref' ? 'bg-pink-600/80 text-white border-pink-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                        >
                            Base Ref
                        </button>
                        <button
                            type="button"
                            onClick={() => setConceptBrandingSubtab('variations')}
                            className={`text-xs px-3 py-1.5 rounded border ${conceptBrandingSubtab === 'variations' ? 'bg-pink-600/80 text-white border-pink-500' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-500'}`}
                        >
                            Variations
                        </button>
                    </>
                )}
            </div>
        </div>
    );
});
