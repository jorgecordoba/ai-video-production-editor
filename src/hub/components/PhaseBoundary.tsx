import React from 'react';

type Props = { label: string; onRetry: () => void; children: React.ReactNode };

/** A phase that cannot be read or drawn says so in its place: the rest of the app, Save included, stays. */
export class PhaseBoundary extends React.Component<Props, { failed: boolean }> {
    declare props: Readonly<Props>;
    state = { failed: false };

    static getDerivedStateFromError() { return { failed: true }; }

    componentDidCatch(error: unknown) { console.error('A phase could not be shown.', error); }

    render() {
        if (!this.state.failed) return this.props.children;
        return (
            <div className="pk-alert pk-alert--danger flex items-center justify-between gap-3" role="alert" data-testid="phase-failed">
                <span>{this.props.label} could not be opened. Your project is still open. If trying again does not help, save it and restart the app.</span>
                <button type="button" className="toolbar-button" onClick={this.props.onRetry}>Try again</button>
            </div>
        );
    }
}
