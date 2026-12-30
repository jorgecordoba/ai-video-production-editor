import React from 'react';

type Props = { onFail: () => void; children: React.ReactNode };

/** A window that cannot be drawn closes: the page behind it, Save included, stays. Give it a `key` that changes when it opens again. */
export class WindowBoundary extends React.Component<Props, { failed: boolean }> {
    declare props: Readonly<Props>;
    state = { failed: false };

    static getDerivedStateFromError() { return { failed: true }; }

    componentDidCatch(error: unknown) {
        console.error('A window could not be shown.', error);
        this.props.onFail();
    }

    render() { return this.state.failed ? null : this.props.children; }
}
