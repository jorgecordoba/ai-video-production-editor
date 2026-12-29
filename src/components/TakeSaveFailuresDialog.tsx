import React from 'react';
import type { SkippedTake, TakeFailureDecision } from '../utils/shotTakes';

interface TakeSaveFailuresDialogProps {
    failures: SkippedTake[];
    onDecide: (decision: TakeFailureDecision) => void;
}

/**
 * Asked during a manual save when some takes could not be read, before anything is written.
 * Unreadable takes stay pending (kept by URL, retried on every save) unless removed here.
 * Temporary failures (offline, timeouts) will probably load later; permanent ones (dead blob:
 * URLs, unreadable files, 404) will not, so removing them is the default.
 */
export const TakeSaveFailuresDialog: React.FC<TakeSaveFailuresDialogProps> = ({ failures, onDecide }) => {
    const transient = failures.filter((failure) => failure.kind === 'transient');
    const permanent = failures.filter((failure) => failure.kind === 'permanent');
    // Keep pending takes by default when some may still load; remove them when none can.
    const primary: TakeFailureDecision = transient.length > 0 ? 'keep' : 'remove';
    const button = (decision: TakeFailureDecision, label: string, hint: string) => (
        <button
            type="button"
            onClick={() => onDecide(decision)}
            title={hint}
            autoFocus={decision === primary}
            className={decision === primary
                ? 'px-4 py-2 rounded-lg bg-white text-black text-sm font-semibold hover:bg-gray-200'
                : 'px-4 py-2 rounded-lg border border-gray-700 text-sm text-gray-200 hover:bg-gray-800'}
        >
            {label}
        </button>
    );

    return (
        <div className="studio-workspace fixed inset-0 z-[320] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-labelledby="take-save-failures-title">
            <div className="bg-[#121212] w-full max-w-2xl max-h-[85vh] rounded-2xl border border-gray-800 flex flex-col shadow-2xl overflow-hidden">
                <div className="p-6 border-b border-gray-800">
                    <h2 id="take-save-failures-title" className="text-lg font-semibold text-white">
                        {failures.length === 1 ? 'One take could not be read' : `${failures.length} takes could not be read`}
                    </h2>
                    <p className="text-sm text-gray-400 mt-1">
                        Nothing has been saved yet. {transient.length > 0 && 'Takes that failed for a temporary reason can stay pending: they are kept and saved on a later save. '}
                        {permanent.length > 0 && 'Takes that cannot be read any more stay listed until you remove them.'}
                    </p>
                </div>
                <ul className="p-6 overflow-y-auto space-y-2 text-sm">
                    {failures.map((failure) => (
                        <li key={`${failure.shot}-${failure.take}-${failure.label}`} className="rounded-lg border border-gray-800 p-3">
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-gray-100 font-medium">Shot {failure.shot} · take {failure.take}</span>
                                <span className={failure.kind === 'transient' ? 'text-amber-300 text-xs' : 'text-red-300 text-xs'}>
                                    {failure.kind === 'transient' ? 'Temporary: can be retried' : 'Cannot be read any more'}
                                </span>
                            </div>
                            <p className="text-xs text-gray-500 mt-1 break-all">{failure.label}</p>
                            <p className="text-xs text-gray-400 mt-1">{failure.reason}</p>
                        </li>
                    ))}
                </ul>
                <div className="p-6 border-t border-gray-800 flex flex-wrap justify-end gap-2">
                    {button('cancel', 'Cancel save', 'Do not save now.')}
                    {button('remove', 'Remove these takes and save', 'Remove the failed takes from their shots (Undo brings them back) and save the rest.')}
                    {button('retry', 'Retry', 'Try to read the failed takes again.')}
                    {button('keep', 'Save and keep them pending', 'Save now; the takes stay in the project and are retried on every save.')}
                </div>
            </div>
        </div>
    );
};
