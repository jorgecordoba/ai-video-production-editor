import type { MarketingImageModel } from '../models.ts';
import { ModelPicker } from '../../components/ModelPicker';
import { groupImageModelsByHost } from '../../utils/imageModelHosts';
import { liveImageModelEnv } from '../../services/modelAvailability';
import { isReplicateGoogleProvider } from '../../services/googleModelProvider';
import ExtraAssetsSection from '../../components/ExtraAssetsSection';
import { hub, setImageSize, setMarketingImageModel } from '../state.ts';
import { projectStore, setStoryBible } from '../../project/session.ts';
import { handleGenerateMarketingAsset } from '../marketing.ts';
import { MARKETING_PICKER_OPTIONS } from '../models.ts';
import { observer } from '../../state/observer.ts';
import { app } from '../../app/appState.ts';

export const MarketingPhase = observer(function MarketingPhase() {
    const { marketingImageModel, imageSize } = hub.get();
    const { apiKeyReady } = app.get();
    const { storyBible, references, shotPrompts } = projectStore.get();
    return (
        <div className="h-full overflow-y-auto">
            <div className="pk-card mb-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h3 className="text-lg font-semibold text-white">Marketing Image Models</h3>
                        <p className="text-xs text-gray-400">Choose the generator for posters, thumbnails, and promo creatives.</p>
                    </div>
                    {(marketingImageModel === 'gemini-pro' || marketingImageModel === 'seedream' || marketingImageModel === 'nano-21' || marketingImageModel === 'nano-3' || marketingImageModel === 'nano-banana-2-fal' || marketingImageModel === 'nano-banana-21-fal' || marketingImageModel === 'wan-2.7-image-pro' || marketingImageModel === 'qwen-image-21-fal' || marketingImageModel === 'machgen-flux2-dev' || marketingImageModel === 'machgen-hidream-o1') && (
                        <div className="flex items-center gap-2">
                            <span className="text-[11px] text-gray-400">Output Size</span>
                            <select
                                value={imageSize}
                                onChange={(e) => setImageSize(e.target.value as any)}
                                className="bg-gray-900 text-white text-xs font-semibold py-1 px-2 rounded-md border border-gray-700 focus:outline-none"
                            >
                                {marketingImageModel === 'seedream' ? (
                                    <>
                                        <option value="2K">2K</option>
                                        <option value="4K">4K</option>
                                    </>
                                ) : (
                                    <>
                                        <option value="1K">1K</option>
                                        <option value="2K">2K</option>
                                        <option value="4K">4K</option>
                                    </>
                                )}
                            </select>
                        </div>
                    )}
                </div>
                <div className="mt-3">
                    <ModelPicker
                        options={MARKETING_PICKER_OPTIONS}
                        value={marketingImageModel}
                        onChange={(id) => setMarketingImageModel(id as MarketingImageModel)}
                        group={(list, selected) => groupImageModelsByHost(list, selected, liveImageModelEnv())}
                        testId="marketing-model-picker"
                        minWidthClass="min-w-0"
                    />
                </div>
                {(!apiKeyReady && !isReplicateGoogleProvider() && (marketingImageModel === 'gemini-pro' || marketingImageModel === 'imagen' || marketingImageModel === 'nano')) && (
                    <div className="mt-2 text-[11px] text-amber-400">
                        Gemini API key required for Google-hosted models.
                    </div>
                )}
                {(marketingImageModel === 'qwen' || marketingImageModel === 'qwen-multiangle' || marketingImageModel === 'qwen-multiangle-fal') && (
                    <div className="mt-2 text-[11px] text-gray-400">
                        Tip: Upload a base image first to unlock edit/multi-angle models.
                    </div>
                )}
            </div>
            <ExtraAssetsSection
                extraAssets={storyBible.extraAssets || null}
                onChange={(update) => setStoryBible((prev) => ({ ...prev, extraAssets: update(prev.extraAssets || { assets: [] }) }))}
                references={references}
                shotPrompts={shotPrompts}
                storyTitle={storyBible.title}
                apiKeyReady={apiKeyReady || isReplicateGoogleProvider() || marketingImageModel === 'nano-banana-pro'}
                onGenerateAsset={(assetId) => { void handleGenerateMarketingAsset(assetId); }}
            />
        </div>
    );
});
