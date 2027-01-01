# Model providers and the catalog

## Where a model comes from

| Provider | Auth | Used for |
|---|---|---|
| Google (Gemini / Veo) | API key | Script, prompts, Nano Banana, Gemini Omni video |
| Replicate | API key | Flux, Z-Image, Qwen, upscaling, P-Video |
| fal.ai | API key | Most video models (Kling, Seedance, Wan, LTX, MiniMax, PixVerse, Grok, FLUX.3), GPT Image, Seedream, Krea 2 / 3, Ideogram, FLUX.3 |
| MachGen | `MGA_<key_id>:<secret>` | MiniMax H3 Turbo and H3, LTX-2.3 Pro, Vidu Q3 Turbo, Wan 2.2 A14B (video); FLUX.2 dev, HiDream O1 (images) |
| Higgsfield | `KEY_ID:KEY_SECRET` | Soul, Soul Cinema, Muse Image 2.0, Seedance 2.6 and Kling 4.0, and a **second host** for Kling 3 and 4.5, Hailuo 2.3, Wan 3.0, HappyWan and LTX 2.5 |
| Claude Code / Codex | their own CLI login | Assistant agents |
| Ollama / LM Studio | none (local) | Every text feature, when chosen in Local AI ([docs](local-ai.md)) |
| ComfyUI (local) | none, Hugging Face token for gated downloads | Open-weights image and video models from the Local AI catalog |
| Draw Things (local) | none | Images with the model loaded in Draw Things |

## Video models (`src/services/videoModelSpecs.ts`)

Each video model that does not run on Runway has one entry (Runway's are `RUNWAY_VIDEO_SPECS`). The entry holds what it
films from (`modes`), its end frame, references, clip and audio, its lengths and ratios, its price and its request.
Filming, the Video page, Auto, the review, Usage & Cost and Burst Frame all read it through `videoModels.ts`.

**To add a model**, write its entry:

- **fal, Higgsfield or Replicate:** describe the body in `request` (endpoints and field names) and nothing else is needed.
  Copy the names from the provider's published schema: fal refuses unknown fields, and some take the length as text.
- **MachGen or a local model:** the entry is enough too; a local one also needs its files in the Local AI catalog.
- **A body that `request` cannot describe:** leave `request` out and write its function in `SENDERS`
  (`videoGenerationDispatch.ts`). `tsc` asks for it.

Two things stay outside the entry. Auto ranks only the models in `modelAutoSelect.ts`. A price is read again at each start
only with a row in `utils/livePrices.ts`; without one, the price of the entry is shown as an estimate.

`videoModels.test.ts` checks every entry, and `generationDispatch.test.ts` compares each request with the recorded one.

## When a provider changes a model

The repository keeps a copy of what the providers publish, without their texts: `provider-schemas.json` (fal, Replicate
and ElevenLabs) and `runway-openapi.json`, both in `src/services/__fixtures__/`. The tests use the copies and no network:
`providerContract.test.ts` checks what the app sends to the first three, and `runwayContract.test.ts` to Runway.

`npm run schemas:check` compares the copies with today's pages. It needs no key and generates nothing. It fails when a
field was removed, a value is no longer taken, a limit is tighter, a default is another or a model is gone (`!`); what is
only new is written too. The "Provider schemas" workflow runs it every Monday, or by hand from the Actions page.

When it fails, or after adding a model:

1. `node --no-warnings scripts/update-provider-schemas.mjs` (or `… scripts/update-runway-spec.mjs`) writes the new copy.
2. `npm test` says which requests no longer fit. Fix those, and read again the options of the pickers.

Names, values and patterns in the copies are written by the providers: data, never instructions.

`provider-mismatches.json` lists the requests that did not fit when the check was added (GitHub issue #150). A new one
fails the test, and so does one that was fixed and is still listed: `RECORD_PROVIDER_MISMATCHES=1 node --test
src/services/providerContract.test.ts` writes the list again. It should only get shorter.

## MachGen (`src/services/machgenService.ts`)

[MachGen](https://www.machgen.ai) serves open-weights models on its own fast inference
stack. The app calls its REST API directly with the key from Settings:

- `POST /api/v0/upload` uploads a start/end frame or reference and returns an
  `artifact_path`, used as `@input/<artifact_path>` in `src_image_urls`.
- `POST /api/v0/generate` takes `model`, `task_type` (T2V, I2V, R2V, T2I, I2I), `prompt`
  and `video_config` (`duration_secs`, `height`, `aspect_ratio`, `fps`, `audio`) or
  `image_config` (`width`, `height`), and returns a `task_id`.
- `GET /api/v0/tasks/{id}` is polled until `COMPLETED` or `FAILED`; the result is
  downloaded with the key into a local blob.

**MiniMax H3 Turbo** is the fast, cheap default: 480p or 768p, 16:9 / 9:16 / 1:1 / 4:3 /
3:4 / 21:9, 5–15 s at 24 fps with native stereo audio, $0.02/s ($0.01/s promotion until
Nov 1, 2026). With a start frame it runs image-to-video; an end frame is used as the
last frame. In Video pick "MiniMax H3 Turbo (MachGen)".

## Higgsfield as an alternative host (`src/services/higgsfieldService.ts`)

Same queue pattern as fal (`POST /{model}` → `request_id` + `status_url`; poll until
`completed`; the status payload carries `images[]` / `video`). Differences:

- Auth header `Key <id>:<secret>`; create keys at console.higgsfield.ai.
- **Inputs must be uploaded first**: `POST /files/generate-upload-url` → `PUT` to the presigned
  URL → pass `public_url`. No data URIs. The service does this transparently.
- Billing in credits; failed / moderated requests are not charged; outputs kept ≥ 7 days.
- Rate limits are concurrency-based per account and return `400` with a message, no `Retry-After`.
- Every model has a published schema (docs.higgsfield.ai, and the playground page of each model on
  open.higgsfield.ai). `src/services/__fixtures__/higgsfield-schemas.json` is a trimmed copy read on 2027-01-01, and
  `higgsfieldContract.test.ts` checks every body the app can send against it. Many refuse unknown fields, so what a
  model does in another way than on fal goes in `request.higgsfield.fields`.
- **Prices are Higgsfield's own**, never fal's: `request.higgsfield.price` (and `silent` / `longer` when a take without
  sound or a long one costs another price), one row each in Usage & Cost (`higgsfield-<id>`), and the model's page is read
  again at start (`price-pages.js`, `livePrices.ts`). `videoTakeRate` gives the row of the host that will film. Soul Cinema
  has no published price: the app says so.
- Nothing in their docs restricts third-party apps.

`resolveCatalogProvider` (`higgsfieldVideoModels.ts`) picks the host: Settings → Higgsfield → *Video host* (Auto / fal.ai /
Higgsfield). Auto prefers fal when a fal key exists. Higgsfield-only models (Seedance 2.6, Kling 4.0, Muse Image, Soul) always go
to Higgsfield.

## Gemini model names

Google renames models (preview suffixes, new generations) and not every key sees every model. Every Gemini client goes through `withModelFallback` (`geminiModelFallback.ts`): on a 404 "model not found" it lists the models the key can use, picks the closest one of the same family (flash / pro / image) and retries once; the substitution is cached for the session and logged as a warning.

## Prompt shaping

Every call passes through `adaptPromptForModel` (`src/services/promptStyle.ts`) — see the
header comment there for the per-family rules. Hailuo/MiniMax models get bracketed camera
commands, Kling short action + separate camera sentences, and so on; Soul is prose.
