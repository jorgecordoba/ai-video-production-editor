/** The age the main image shows. Under 18 changes what may be generated, so an empty field stays empty. */
export const BaseAgeField = ({ age, onPick, label = 'Age', hint }: { age: number | undefined; onPick: (age: number | undefined) => void; label?: string; hint?: string }) => (
    <label className="pk-field">
        <span>{label}</span>
        <input
            type="number"
            min={1}
            max={110}
            value={age ?? ''}
            placeholder="e.g. 32"
            title={hint}
            className="app-input"
            onChange={(event) => { const years = Math.round(Number(event.target.value)); onPick(years > 0 ? Math.min(110, years) : undefined); }}
        />
    </label>
);
