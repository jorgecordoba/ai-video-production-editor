import type { ReferenceItem } from '../../../types';
import { projectStore } from '../../../project/session.ts';
import { observer } from '../../../state/observer.ts';
import { getReferenceAngleMeta } from '../../prompts/presets.ts';
import { isPartShown } from '../../castParts.ts';
import { hub, setConceptBrandingSubtab, setConceptCharacterSubtab, setConceptEntityTab, setConceptEnvironmentSubtab, setConceptPropSubtab } from '../../state.ts';

type Tab<Id> = { id: Id; label: string; count?: number };

const Tabs = <Id extends string>({ label, tabs, open, onOpen }: { label: string; tabs: Array<Tab<NoInfer<Id>>>; open: Id; onOpen: (id: NoInfer<Id>) => void }) => (
    <div className="char-tabs char-tabs--page" role="group" aria-label={label}>
        {tabs.map(({ id, label: name, count }) => (
            <button key={id} type="button" aria-pressed={id === open} onClick={() => onOpen(id)}>{name}{count === undefined ? null : <small>{count}</small>}</button>
        ))}
    </div>
);

/** What the page shows and which references, with how many there are. */
export const ConceptTabs = observer(function ConceptTabs() {
    const { conceptEntityTab, conceptCharacterSubtab, conceptEnvironmentSubtab, conceptPropSubtab, conceptBrandingSubtab } = hub.get();
    const { references } = projectStore.get();
    const of = (...types: Array<ReferenceItem['type']>) => references.filter(({ type }) => types.includes(type));
    const cast = of('character');
    const sum = (count: (character: ReferenceItem) => number | undefined) => cast.reduce((all, character) => all + (count(character) ?? 0), 0);
    const views = ([
        { id: 'base_ref', label: 'Base Ref' },
        { id: 'angles', label: 'Angles', count: sum((character) => getReferenceAngleMeta(character).length) },
        { id: 'outfits', label: 'Outfits', count: sum(({ outfits }) => outfits?.length) },
        { id: 'ages', label: 'Ages', count: sum(({ ageVariants }) => ageVariants?.length) },
    ] as const).filter((view) => view.id === 'base_ref' || isPartShown(view.count || (view.id === 'outfits' && cast.some(({ swimsuitBaseUrl }) => swimsuitBaseUrl)), view.id === conceptCharacterSubtab));
    const areas = ([
        { id: 'characters', label: 'Characters', count: cast.length },
        { id: 'environments', label: 'Environments', count: of('environment').length },
        { id: 'props', label: 'Props', count: of('prop').length },
        { id: 'branding', label: 'Branding', count: of('product').length },
    ] as const).filter((area) => area.id === 'characters' || area.id === 'environments' || isPartShown(area.count, area.id === conceptEntityTab));
    return (
        <div className="char-tabs-row">
            <Tabs
                label="Areas of Concept"
                open={conceptEntityTab}
                onOpen={setConceptEntityTab}
                tabs={areas}
            />
            {conceptEntityTab === 'characters' && views.length > 1 && <Tabs label="Views of the characters" open={conceptCharacterSubtab} onOpen={setConceptCharacterSubtab} tabs={views} />}
            {conceptEntityTab === 'environments' && <Tabs label="Views of the environments" open={conceptEnvironmentSubtab} onOpen={setConceptEnvironmentSubtab} tabs={[{ id: 'base_ref', label: 'Base Ref' }, { id: 'angles', label: 'Angles' }, { id: 'time_of_day', label: 'Time of Day' }]} />}
            {conceptEntityTab === 'props' && <Tabs label="Views of the props" open={conceptPropSubtab} onOpen={setConceptPropSubtab} tabs={[{ id: 'base_ref', label: 'Base Ref' }, { id: 'angles', label: 'Angles' }, { id: 'state', label: 'State' }]} />}
            {conceptEntityTab === 'branding' && <Tabs label="Views of the branding" open={conceptBrandingSubtab} onOpen={setConceptBrandingSubtab} tabs={[{ id: 'base_ref', label: 'Base Ref' }, { id: 'variations', label: 'Variations' }]} />}
        </div>
    );
});
