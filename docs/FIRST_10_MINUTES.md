# First 10 Minutes: Beginner Walkthrough

This guide is for people who just found the repository and want to open the app, understand the core workflow, and create their first generation project in under 10 minutes.

Prefer to watch? The [4-minute video setup](https://youtu.be/p99IG1m5ybU) shows the desktop app of the original project. The steps of a film are the same; the install, the start and many screens are not.

---

## 1. Getting the App

You need Node.js 22.18 or newer, or Docker ([DOCKER.md](DOCKER.md)).

```bash
git clone https://github.com/jorgecordoba/ai-video-production-editor.git
cd ai-video-production-editor
npm install
npm start
```

It opens in your browser and only this computer can reach it. Choose or create a project folder, and add your provider keys in Settings.
For work on the look of the page alone, `npm run dev` serves it at `http://localhost:5173/` without projects.

---

## 2. Visual Walkthrough: First 10 Minutes in the Studio

### Step 1: First Launch & Studio Overview
When you first open the studio, you are greeted by the macOS-style production shell with a source-list sidebar, slim toolbar, and quick access to projects.

![Studio Overview](assets/screenshots/studio-library.png)

The studio organizes production into a single continuous loop:
```text
script -> Director -> concepts -> storyboard -> AI filming
       -> continuity review -> re-film queue -> edit -> export
```

The main surfaces to inspect first:

| Surface | Why it matters |
| --- | --- |
| Project | The core script-to-filming production workspace (Project Hub). |
| Create → Images / Video | Provider-facing generation surfaces for stills and motion clips. |
| Review / Requests | Feedback, QA, and shot task surfaces. |
| Deliver → Export | Timeline and handoff utilities for downstream work. |

### Step 2: Input Your Script or Load the Demo Project
Navigate to **Project** in the sidebar (under the Project group). You can paste your own screenplay into the editor or load preloaded demo files from `examples/demo-project`:
- `script.md`
- `project-brief.md`
- `shot-list.md`

![Script Workspace](assets/screenshots/studio-script.png)

The Director agent can automatically parse scenes, identify speaking characters, and flag required visual elements.

### Step 3: Run the Director Pass & Build the Storyboard
Inside **Project**, switch to the **Storyboard** phase. The Director pass turns your screenplay into structured shot cards with camera bodies, lenses, and framing rules.

![Storyboard Step](assets/screenshots/studio-storyboard.png)

- Set camera lenses (e.g., 35mm Prime, 50mm Anamorphic).
- Choose director styles and aspect ratios (16:9, 9:16, 2.39:1).
- Use Gemini continuity review to verify visual consistency across shots.

### Step 4: Concept Generation & AI Filming
Open **Create → Images** to generate character and concept stills, and **Create → Video** to generate motion shots.

![Image Generation](assets/screenshots/studio-image-gen.png)

![Video Filming](assets/screenshots/studio-video-gen.png)

- **Providers & Models:** Generate image and motion clips using supported provider integrations (such as fal.ai, Replicate, and Google Gemini) to run models including Kling, Seedance, Wan, LTX, and FLUX according to each provider's catalog.
- Use **Auto Model** or manually select engines tailored for performance, characters, or landscapes.
- Turn approved storyboard frames into motion clips with start/end frame interpolation.

---

## 3. Use the Demo Project

Open the demo files in `examples/demo-project`:

- `script.md`
- `project-brief.md`
- `shot-list.md`

Create a new project named `Rainline` and paste the script into the Script or
Project Hub script field. The brief and shot list give you continuity anchors
to compare against generated Director/storyboard results.

Suggested first test:

1. Run a Director pass.
2. Apply the Director treatment.
3. Generate concepts for Mira, the memory device, and the neon market street.
4. Generate storyboard frames for shots 1, 3, 5, and 9.
5. Generate one video clip from an approved frame.
6. Run continuity review after rendered shots exist.

## 4. Inspect the Code by Capability

Start with the [Capability Map](CAPABILITY_MAP.md). It links public product
capabilities to code areas, including:

- `src/hub/`
- `src/services/studioAgentTaskService.ts`
- `src/services/studioAutomationService.ts`
- `src/services/geminiEmbeddingService.ts`
- `src/utils/sequence.ts`

This is the fastest way to see that the app is a production system, not only a
single prompt form.

## 5. Pick One Useful Contribution

If you want to help, start small:

- improve one setup or workflow doc,
- add screenshots for one workspace,
- fix one provider error message,
- add one focused test around a pure utility.

Use [Contributor Paths](CONTRIBUTOR_PATHS.md) to choose a lane.

## 6. What to Avoid

- Do not commit `.env`, `.env.local`, provider keys, certificates, generated
  private media, release builds, or local virtual environments.
- Do not add a provider model unless the inputs, cost behavior, and failure
  modes are understandable to users.
- Do not start with a huge refactor. The app has many production surfaces, so
  small verified changes are easier to review.

## Quick Commands

```bash
npm run build:web
npm test
npm run check:public-release
```
