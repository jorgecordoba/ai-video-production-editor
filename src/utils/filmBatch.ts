/** A cancel from the Activity center (fal "Cancelled.", an aborted request): the batch stops. */
export const isFilmCancellation = (error: unknown) => {
  const reason = error instanceof Error ? error.message : String(error);
  return reason === 'Cancelled.' || (error as { name?: string } | null)?.name === 'AbortError';
};

/**
 * Film shots one after the other (Film all, Film persona shots). `film` resolves true when the shot
 * was filmed, false when nothing was started, and rejects when the render failed or was cancelled:
 * only filmed shots are counted, and a cancel stops the rest (review 6, M3; review 4, #17).
 */
export const runFilmBatch = async <S,>(
  shots: S[],
  film: (shot: S) => Promise<boolean>,
  label: (shot: S) => string,
  onError: (shot: S, error: unknown) => void = () => {},
): Promise<{ generatedCount: number; failures: string[]; stopped: boolean }> => {
  let generatedCount = 0;
  const failures: string[] = [];
  for (const shot of shots) {
    try {
      if (await film(shot)) generatedCount += 1;
      else failures.push(`Shot ${label(shot)}: nothing was filmed (no storyboard or start frame).`);
    } catch (error) {
      onError(shot, error);
      failures.push(`Shot ${label(shot)}: ${error instanceof Error ? error.message : String(error)}`);
      if (isFilmCancellation(error)) {
        failures.push('The rest of the batch was stopped.');
        return { generatedCount, failures, stopped: true };
      }
    }
  }
  return { generatedCount, failures, stopped: false };
};
