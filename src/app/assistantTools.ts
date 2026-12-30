import type { FunctionDeclaration } from '@google/genai';
import { Type } from '@google/genai';
import { derived } from '../state/store.ts';
import { PROJECT_HUB_PHASES } from './appConfig.ts';
import { getAssistantWorkspaceEnum } from './assistantContext.ts';

export const getAssistantTools = derived<FunctionDeclaration[]>(() => [
    {
        name: 'navigateWorkspace',
        description: 'Open a workspace tab.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                workspace: {
                    type: Type.STRING,
                    enum: getAssistantWorkspaceEnum(),
                    description: 'Workspace id to open.',
                },
            },
            required: ['workspace'],
        },
    },
    {
        name: 'openSettings',
        description: 'Open the settings modal.',
        parameters: { type: Type.OBJECT, properties: {} },
    },
    {
        name: 'openProjectPicker',
        description: 'Open the project picker to load or select a project.',
        parameters: { type: Type.OBJECT, properties: {} },
    },
    {
        name: 'toggleSnapping',
        description: 'Toggle timeline snapping on or off.',
        parameters: { type: Type.OBJECT, properties: {} },
    },
    {
        name: 'splitClipAtPlayhead',
        description: 'Split the selected clip at the current playhead position.',
        parameters: { type: Type.OBJECT, properties: {} },
    },
    {
        name: 'addTrack',
        description: 'Add a new track to the timeline, up to three of each kind.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                type: { type: Type.STRING, enum: ['video', 'audio'] },
            },
            required: ['type'],
        },
    },
    {
        name: 'researchMoodboardFrames',
        description: 'Search internet images for moodboard research and import them to the Moodboard workspace. Can also extract still frames from direct video URLs.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                query: { type: Type.STRING, description: 'Research query for image search (for example: cinematic noir rainy street).' },
                sourceUrls: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Optional web/image/video URLs to import from.' },
                categoryId: { type: Type.STRING, description: 'Optional moodboard category id, for example lighting or composition.' },
                maxResults: { type: Type.NUMBER, description: 'Maximum imported images (1-24).' },
                extractFrames: { type: Type.BOOLEAN, description: 'If true, extract still frames from video URLs.' },
                framesPerVideo: { type: Type.NUMBER, description: 'How many frames to extract per video URL (1-6).' },
            },
        },
    },
    {
        name: 'getStudioAgentStatus',
        description: 'Inspect the Studio Agent runtime, including current state, pending approval, selected clip, and current image target.',
        parameters: { type: Type.OBJECT, properties: {} },
    },
    {
        name: 'studioAgentWriteProjectScript',
        description: 'Use the Studio Agent to write a script from an idea and place it into Project Hub > Script.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                prompt: {
                    type: Type.STRING,
                    description: 'Creative brief or idea for the script.',
                },
                length: {
                    type: Type.STRING,
                    enum: ['teaser', 'trailer', 'short', 'feature', 'commercial', 'micro-drama', 'reelshort'],
                    description: 'Optional target script format.',
                },
                mode: {
                    type: Type.STRING,
                    enum: ['fast', 'slow'],
                    description: 'Optional writing mode.',
                },
                useSetting: {
                    type: Type.BOOLEAN,
                    description: 'Optional. false leaves out Setting (Script > Setting) this time. When the user has it off, it is never sent.',
                },
            },
            required: ['prompt'],
        },
    },
    {
        name: 'studioAgentImproveProjectScript',
        description: 'Use the Studio Agent to refine the current script with assistant instructions and Script Doctor passes.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                instruction: {
                    type: Type.STRING,
                    description: 'Optional rewrite direction for the current script.',
                },
                targetScore: {
                    type: Type.NUMBER,
                    description: 'Optional target Script Doctor score.',
                },
                maxPasses: {
                    type: Type.NUMBER,
                    description: 'Optional maximum Script Doctor passes.',
                },
            },
        },
    },
    {
        name: 'studioAgentNavigateWorkspace',
        description: 'Use the Studio Agent to switch to a workspace with observe-plan-act-verify execution.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                workspace: {
                    type: Type.STRING,
                    enum: getAssistantWorkspaceEnum(),
                    description: 'Workspace id to open.',
                },
            },
            required: ['workspace'],
        },
    },
    {
        name: 'studioAgentSetProjectPhase',
        description: 'Use the Studio Agent to move the Project Hub to a specific phase.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                phase: {
                    type: Type.STRING,
                    enum: PROJECT_HUB_PHASES,
                    description: 'Project Hub phase identifier.',
                },
            },
            required: ['phase'],
        },
    },
    {
        name: 'studioAgentRunProjectWorkflow',
        description: 'Use the Studio Agent to queue and run a bundled Project Hub workflow from script through storyboard, with automatic resume support.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                prompt: {
                    type: Type.STRING,
                    description: 'Optional script brief. If omitted, the current project script is reused.',
                },
                length: {
                    type: Type.STRING,
                    description: 'Optional script format such as teaser, trailer, short, feature, commercial, micro-drama, or reelshort.',
                },
                mode: {
                    type: Type.STRING,
                    enum: ['fast', 'slow'],
                    description: 'Optional writing mode when generating a fresh script.',
                },
                conceptLimit: {
                    type: Type.NUMBER,
                    description: 'Optional maximum number of concept references to generate in this run.',
                },
                storyboardLimit: {
                    type: Type.NUMBER,
                    description: 'Optional maximum number of storyboard images to generate in this run.',
                },
                includeVideos: {
                    type: Type.BOOLEAN,
                    description: 'Whether the run should continue into storyboard video generation.',
                },
                videoLimit: {
                    type: Type.NUMBER,
                    description: 'Optional maximum number of storyboard videos to generate when includeVideos is true.',
                },
            },
        },
    },
    {
        name: 'studioAgentResumeTaskQueue',
        description: 'Resume the current Studio Agent run queue from the next incomplete or blocked step.',
        parameters: { type: Type.OBJECT, properties: {} },
    },
    {
        name: 'studioAgentRunDirectorPass',
        description: 'Use the Studio Agent to analyze the current script and prepare a director treatment.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                useSetting: {
                    type: Type.BOOLEAN,
                    description: 'Optional. false leaves out Setting (Script > Setting) this time. When the user has it off, it is never sent.',
                },
            },
        },
    },
    {
        name: 'studioAgentGenerateProjectConcepts',
        description: 'Use the Studio Agent to build concept references from the script and generate concept images for them.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                limit: {
                    type: Type.NUMBER,
                    description: 'Optional maximum number of concept references to generate.',
                },
                useSetting: {
                    type: Type.BOOLEAN,
                    description: 'Optional. false leaves out Setting (Script > Setting) this time. When the user has it off, it is never sent.',
                },
            },
        },
    },
    {
        name: 'studioAgentGenerateEnvironmentAngles',
        description: 'Use the Studio Agent to generate camera coverage angles (left, right, reverse, top, detail zones) for environment concept references, with the angle model chosen in the Environments tab.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                environmentName: {
                    type: Type.STRING,
                    description: 'Optional environment name or part of it. Omit to cover every environment that has a base image.',
                },
            },
        },
    },
    {
        name: 'studioAgentApplyDirectorTreatment',
        description: 'Use the Studio Agent to apply the latest director treatment into storyboard shots.',
        parameters: { type: Type.OBJECT, properties: {} },
    },
    {
        name: 'studioAgentGenerateStoryboardImages',
        description: 'Use the Studio Agent to batch-generate pending storyboard images.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                limit: {
                    type: Type.NUMBER,
                    description: 'Optional maximum number of storyboard shots to generate.',
                },
            },
        },
    },
    {
        name: 'studioAgentGenerateStoryboardVideos',
        description: 'Use the Studio Agent to batch-generate storyboard videos from ready shots.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                limit: {
                    type: Type.NUMBER,
                    description: 'Optional maximum number of storyboard shots to film.',
                },
            },
        },
    },
    {
        name: 'studioAgentSelectTimelineClip',
        description: 'Use the Studio Agent to focus a timeline clip. If clipId is omitted, use the currently selected clip.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                clipId: {
                    type: Type.STRING,
                    description: 'Optional clip id. Omit to use the currently selected clip.',
                },
            },
        },
    },
    {
        name: 'studioAgentResearchWeb',
        description: 'Use the Studio Agent to run Brave web, news, or image research in read-only mode.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                query: {
                    type: Type.STRING,
                    description: 'Research query.',
                },
                kind: {
                    type: Type.STRING,
                    enum: ['web', 'news', 'image'],
                    description: 'Optional research mode.',
                },
            },
            required: ['query'],
        },
    },
    {
        name: 'studioAgentAnalyzeImage',
        description: 'Use the Studio Agent to analyze the current image target or a provided image URL.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                imageUrl: {
                    type: Type.STRING,
                    description: 'Optional explicit image URL. If omitted, the assistant uses the selected image clip or active storyboard shot image.',
                },
                objective: {
                    type: Type.STRING,
                    description: 'Optional critique focus.',
                },
            },
        },
    },
    {
        name: 'studioAgentEditImage',
        description: 'Use the Studio Agent to run a controlled image edit on the current image target or a provided image URL.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                imageUrl: {
                    type: Type.STRING,
                    description: 'Optional explicit image URL.',
                },
                prompt: {
                    type: Type.STRING,
                    description: 'Required edit instruction.',
                },
                referenceImageUrl: {
                    type: Type.STRING,
                    description: 'Optional style or content reference image URL.',
                },
            },
            required: ['prompt'],
        },
    },
    {
        name: 'studioAgentRelightImage',
        description: 'Use the Studio Agent to relight the current image target or a provided image URL.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                imageUrl: {
                    type: Type.STRING,
                    description: 'Optional explicit image URL.',
                },
                prompt: {
                    type: Type.STRING,
                    description: 'Required relight instruction.',
                },
            },
            required: ['prompt'],
        },
    },
    {
        name: 'approveStudioAgentAction',
        description: 'Approve the currently pending Studio Agent action.',
        parameters: { type: Type.OBJECT, properties: {} },
    },
    {
        name: 'rejectStudioAgentAction',
        description: 'Reject the currently pending Studio Agent action.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                reason: {
                    type: Type.STRING,
                    description: 'Optional rejection reason.',
                },
            },
        },
    },
    {
        name: 'getApiSetupStatus',
        description: 'Get saved API-key status and official setup URLs for providers.',
        parameters: { type: Type.OBJECT, properties: {} },
    },
    {
        name: 'openApiProviderWebsite',
        description: 'Open the official API-key page for a provider.',
        parameters: {
            type: Type.OBJECT,
            properties: {
                provider: {
                    type: Type.STRING,
                    enum: ['gemini', 'replicate', 'fal', 'ltx', 'xai', 'elevenlabs', 'machgen', 'unsplash'],
                },
            },
            required: ['provider'],
        },
    },
    {
        name: 'runSetupCheck',
        description: 'Check setup completeness (API keys, moodboard, first storyboard shots, first video render) and return missing steps with links.',
        parameters: { type: Type.OBJECT, properties: {} },
    },
]);
