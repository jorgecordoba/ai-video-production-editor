import { HostGroupedSelect } from '../../../components/HostGroupedSelect';
import { liveImageModelEnv } from '../../../services/modelAvailability';
import { groupImageModelsByHost } from '../../../utils/imageModelHosts';
import type { ImagePrice } from '../../../utils/imagePrices';
import type { describeSheetModel } from '../../sheetModels.ts';
import { getSheetModels } from '../../sheetModels.ts';
import { PriceTag } from '../PriceTag.tsx';

/** The model of a sheet or a clay, among those of the project, and what one image costs. */
export const SheetModelPicker = ({ name, value, onChange, fromImage, same, prices }: {
    name: string;
    value: string;
    onChange: (model: string) => void;
    /** There is a main image to keep. */
    fromImage: boolean;
    /** What "Same as image model" is now. */
    same: string;
    /** What each image that is made here costs. */
    prices: Array<{ per: string; price: ImagePrice | null }>;
}) => (
    <>
        <HostGroupedSelect
            options={getSheetModels(fromImage, value)}
            value={value}
            onChange={onChange}
            group={(list, selected) => groupImageModelsByHost(list, selected, liveImageModelEnv())}
            leading={[{ id: 'project', label: `Same as image model (${same})` }]}
            groupLabel={(host, label) => (host === 'local' ? 'Local (download in Local AI)' : label)}
            className="app-input char-bar__model"
            title={name}
        />
        {(prices.every(({ price }) => price?.label === prices[0].price?.label) ? [{ per: 'image', price: prices[0].price }] : prices).map(({ per, price }) => <PriceTag key={per} price={price} per={per} />)}
    </>
);

/** Why it cannot run, or what to know before paying. */
export const SheetModelNote = ({ now }: { now: ReturnType<typeof describeSheetModel> }) => (now.problem || now.warning
    ? <p className="pk-hint char-bar__note" role={now.problem ? 'alert' : undefined}>{now.problem || now.warning}</p>
    : null);
