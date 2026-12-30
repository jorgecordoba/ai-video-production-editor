/** Which references look like the same one, written in another way: a script names a place in each of its headings (#237). */
type Named = { id: string; type: string; name?: string; prompt?: string; imageUrl?: string | null };

const words = (text: string) => new Set(text.split(' '));
/** Said of any place: they do not tell one from another. Outside is another picture than inside, so `ext` stays. */
const OF_NO_USE = words('a an the of in at and de del la el las los lo un una y en al int interior continuous continuo continua cont same later moments misma mismo despues');
const ARTICLES = words('a an the de del la el');
const TIMES = words('amanecer alba madrugada manana mediodia dia tarde atardecer ocaso anochecer crepusculo noche medianoche dawn sunrise morning noon midday day afternoon dusk sunset evening twilight night midnight');

/** What a name says, in no order: "Hold of the Star" and "THE STAR - HOLD - CONTINUOUS" say the same. */
const readName = ({ type, name }: Named) => {
    const all = (name || '').slice(0, 300).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\bexterior\b/g, 'ext').match(/[\p{L}\p{N}]+/gu) ?? [];
    const isPlace = type === 'environment';
    const says = (list: string[]) => [...new Set(list)].sort().join(' ');
    const useful = all.filter((word) => !(isPlace ? OF_NO_USE : ARTICLES).has(word));
    return { what: says(useful.filter((word) => !isPlace || !TIMES.has(word))), when: isPlace ? says(useful.filter((word) => TIMES.has(word))) : '' };
};

export type Lookalikes<T> = {
    /** Id → the one it repeats. */
    repeats: Map<string, T>;
    /** Id → the same place at another time of the day: another picture may be wanted. */
    otherTimes: Map<string, T>;
};

export const findLookalikes = <T extends Named>(references: readonly T[]): Lookalikes<T> => {
    const repeats: Lookalikes<T>['repeats'] = new Map();
    const otherTimes: Lookalikes<T>['otherTimes'] = new Map();
    const groups = new Map<string, Map<string, T[]>>();
    for (const reference of references) {
        const { what, when } = readName(reference);
        if (!what) continue;
        const key = `${reference.type} ${what}`;
        const times = groups.get(key) ?? new Map<string, T[]>();
        const same = times.get(when);
        if (same) same.push(reference);
        else times.set(when, [reference]);
        groups.set(key, times);
    }
    /** The one to keep: with an image, or else with a prompt, or else the first. */
    const best = (all: T[]) => all.find(({ imageUrl }) => imageUrl) ?? all.find(({ prompt }) => prompt?.trim()) ?? all[0];
    for (const times of groups.values()) {
        const kept = [...times.values()].map((all) => {
            const keep = best(all);
            for (const other of all) if (other !== keep) repeats.set(other.id, keep);
            return keep;
        });
        if (kept.length < 2) continue;
        const first = best(kept);
        for (const other of kept) if (other !== first) otherTimes.set(other.id, first);
    }
    return { repeats, otherTimes };
};
