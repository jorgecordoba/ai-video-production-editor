import { scriptTextAreaRef } from './inputs.ts';
import { hub } from './state.ts';

/** Runs `run` with the editor of the script once it is on the page: its phase may still be being read (#114). Not if the user goes elsewhere. */
export const whenScriptEditorShows = (run: (area: HTMLTextAreaElement) => void) => {
    const until = Date.now() + 10_000;
    const look = () => {
        if (hub.now().activePhase !== 'script') return;
        const area = scriptTextAreaRef.current;
        if (area) run(area);
        else if (Date.now() < until) setTimeout(look, 50);
    };
    setTimeout(look, 80);
};
