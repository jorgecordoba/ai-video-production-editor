import { withProviderPrices } from '../utils/generationPricing';
import { derived } from '../state/store.ts';
import { app } from './appState.ts';
import { DEFAULT_COST_SETTINGS } from './costRates.ts';

// Apart from costRates.ts, which the state itself starts from.

/** The provider's prices alone, for the questions before paying: a project can come from somebody else, and its rates with it. */
export const getListRates = derived(() => {
    const { currentPrices } = app.get();
    void currentPrices;
    return withProviderPrices(DEFAULT_COST_SETTINGS.rates, DEFAULT_COST_SETTINGS.rates);
});

/** The provider's price read last, except where the project has its own rate (#73). */
export const getEffectiveCostRates = derived(() => {
    const { costSettings, currentPrices } = app.get();
    void currentPrices; // read again when the providers' prices change
    return withProviderPrices(costSettings.rates && costSettings.rates.length > 0 ? costSettings.rates : DEFAULT_COST_SETTINGS.rates, DEFAULT_COST_SETTINGS.rates);
});
