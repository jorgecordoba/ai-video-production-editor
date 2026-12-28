# Mock mode: everything for $0

The app can answer the AI providers itself. Reviewing, generating, takes, failures and recovery work as always, without keys, without money and without sending anything.

**Turn it on** in Settings → Startup & assistant → Mock mode, and start the server again (`Ctrl+C` and `npm start`, or `docker compose restart`): opening the page again is not enough. Or set it where the app is started:

| Variable | Value | What leaves the computer |
| --- | --- | --- |
| `PROVIDER_MODE` | not set, `live` | Everything, as always. |
| | `mixed` | New work for the routes in `LIVE_ROUTE_ALLOWLIST`, and everything that only reads: results, prices, libraries. Reading uses your own keys. |
| | `mock` | Nothing. |
| `LIVE_ROUTE_ALLOWLIST` | `runway, fal:bytedance/seedance-2.5/*, gemini:veo-3.1-*` | For `mixed`. A model can be named only for fal, gemini and replicate. |

`STUDIO_TEST_MODE=1` is `mock` whatever else is set: for runs that must not be able to pay, also of the local server.

`PROVIDER_MODE` is a ceiling: Settings can only choose something safer. A value that is not one of these counts as `mock`, and a route that is not understood stays off.

## What you get

- Pictures, videos and sounds with the length, shape and number you asked for. Each says MOCK in the picture and carries a mark inside the file.
- The header says that the mode is on. An export of a cut with such a file warns about it, in the live mode too. A file that another program saved again can lose the mark, not the text in the picture.
- Prices are shown as always, to try the review before paying, but nothing is added to the usage record.
- Missing keys read as a made-up one. Your own keys are never replaced, and in `mock` never sent.

## Make it fail

Write one of these in the prompt:

| Tag | What happens |
| --- | --- |
| `[[mock:ambiguous]]` | The connection is lost and nobody knows whether the work began. The app says it at the top of the window, under "A paid request needs a check", until you click **Mark as checked**, and never sends it again by itself. |
| `[[mock:slow]]` | The work takes a minute, or the seconds of `[[mock:slow=20]]`: close the app and collect it later. |
| `[[mock:fail=moderation]]` | The provider refuses the prompt. |
| `[[mock:fail=quota]]` | The account has no credit. |
| `[[mock:fail=server]]` | The provider fails. |

## Limits

- Answered: fal, Runway, Gemini (text, images, speech, Veo, Omni), Replicate, BytePlus, xAI and ElevenLabs. Any other address gets an error that says that nothing was sent.
- Off in `mock` and `mixed`: local agents, downloads of local models and AI servers on other computers of your network. ComfyUI and other AI servers on this computer work as always.
- In `mixed`, files for fal and Gemini go up while any of their routes is open, also those for a model that the app answers. A mock file cannot be sent to a real provider by its address.
- Replicate models that the app asks for by version (Z-Image, FireRed, RIFE) are only sent with `replicate`, without a model. Work whose model cannot be told counts as paid in the usage record.
- A video lasts at most 2 minutes.
- In `mock` cloud copies and web libraries are off too.
- Programs you start yourself from the app, such as ComfyUI or the installers of its Python tools, use the network on their own.
- Text answers have the right form and no sense.

The code is in `server/services/mock/`. `tests/e2e/mock.mjs` goes through it in the built app.
