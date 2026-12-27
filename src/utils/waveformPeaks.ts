/** The mean level of each of `samples` equal parts of a sound, the loudest being 1. A silent one is all 0, not NaN. */
export const waveformPeaks = (sound: ArrayLike<number>, samples: number): number[] => {
  const size = Math.floor(sound.length / samples);
  const levels = Array.from({ length: samples }, (_, part) => {
    let sum = 0;
    for (let i = 0; i < size; i += 1) sum += Math.abs(sound[size * part + i]);
    return size ? sum / size : 0; // shorter than its number of parts
  });
  const loudest = levels.reduce((top, level) => Math.max(top, level), 0);
  return loudest ? levels.map((level) => level / loudest) : levels;
};
