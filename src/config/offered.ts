/** Parts whose code is here but that this version does not show or run, because they cannot work yet (#154, #149). Tests turn them on. */
export const offered = {
    /** A copy in Dropbox or Google Drive: nobody can sign in from the page. The link of an old project is kept, asks nothing and sends nothing. */
    cloudSync: false,
    /** The spoken conversation with Gemini: it would ask for the microphone and never start. */
    liveVoice: false,
};

/** Sheets for developers of the app: open the page with `?dev` in its address (#223). */
export const developerTools = (search = typeof window === 'undefined' ? '' : window.location?.search ?? '') => new URLSearchParams(search).has('dev');
