/**
 * Filming with continuity auto-refine renders a shot up to N times: render, review, refine the
 * prompt, render again. Every render is paid. If a later pass fails (moderation, timeout,
 * network), the passes already rendered must still reach the shot, so this never throws once at
 * least one pass has a video: it returns the passes and the failure instead.
 */

export type FilmingAttempt<V, R> = {
  promptText: string;
  video: V;
  review: R | null;
  refinementSummary?: string;
};

export type FilmingRefinement = { summary?: string; refinedPrompt?: string; shouldRetry?: boolean };

export type FilmingAttemptsResult<V, R> = {
  attempts: Array<FilmingAttempt<V, R>>;
  /** Index of the best pass (highest review score, later wins ties). */
  bestIndex: number;
  /** Set when a later pass failed after at least one video was rendered. */
  failure?: unknown;
  /** The pass number (1-based) that failed. */
  failedPass?: number;
};

export const runFilmingAttempts = async <V, R extends { score?: number; status?: string }>(options: {
  initialPrompt: string;
  totalAttempts: number;
  /** Shape the prompt for the render (aspect ratio wording); the review sees the same text. */
  preparePrompt: (prompt: string) => string;
  render: (prompt: string) => Promise<V>;
  review: (video: V, prompt: string) => Promise<R | null>;
  /** Only called when another pass may follow; errors end the loop (the passes so far are kept). */
  refine: (currentPrompt: string, review: R) => Promise<FilmingRefinement>;
  onRefineError?: (error: unknown) => void;
}): Promise<FilmingAttemptsResult<V, R>> => {
  const attempts: Array<FilmingAttempt<V, R>> = [];
  let bestIndex = -1;
  let promptText = options.initialPrompt;

  for (let pass = 1; pass <= options.totalAttempts; pass += 1) {
    const prepared = options.preparePrompt(promptText);
    let video: V;
    try {
      video = await options.render(prepared);
    } catch (error) {
      if (attempts.length === 0) throw error;
      return { attempts, bestIndex: Math.max(0, bestIndex), failure: error, failedPass: pass };
    }
    const review = await options.review(video, prepared);
    attempts.push({ promptText: prepared, video, review });

    const currentIndex = attempts.length - 1;
    const currentScore = review?.score ?? -1;
    const bestScore = bestIndex >= 0 ? (attempts[bestIndex].review?.score ?? -1) : -1;
    if (bestIndex === -1 || currentScore >= bestScore) bestIndex = currentIndex;

    if (!review || review.status === 'aligned' || pass >= options.totalAttempts) break;

    try {
      const refinement = await options.refine(promptText, review);
      attempts[currentIndex].refinementSummary = refinement.summary;
      const nextPrompt = refinement.refinedPrompt?.trim();
      if (!refinement.shouldRetry || !nextPrompt || nextPrompt === promptText.trim()) break;
      promptText = nextPrompt;
    } catch (error) {
      options.onRefineError?.(error);
      break;
    }
  }

  return { attempts, bestIndex: Math.max(0, bestIndex) };
};
