/** Values set at build time (.env, see .env.example). */
export const env = {
    brave: { apiKey: import.meta.env.VITE_BRAVE_SEARCH_API_KEY || '' },
};
