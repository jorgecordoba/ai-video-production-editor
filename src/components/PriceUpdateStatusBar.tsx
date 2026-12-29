import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { updatePricesOnStart, type PriceUpdateStatus } from '../services/priceUpdateService';

/** "Updating latest API prices…" when the app starts (#73): information only, it never asks. */
export const PriceUpdateStatusBar: React.FC = () => {
  const [status, setStatus] = useState<PriceUpdateStatus | null>(null);
  useEffect(() => { void updatePricesOnStart(setStatus); }, []);
  useEffect(() => {
    if (!status || status.state === 'updating') return;
    const timer = window.setTimeout(() => setStatus(null), 5000);
    return () => window.clearTimeout(timer);
  }, [status]);
  if (!status) return null;
  return createPortal(
    <div role="status" data-automation-id="prices.status" data-state={status.state}
      style={{ zIndex: 2147483001 }} // above the start animation (SplashOverlay), which covers the first seconds
      className="pointer-events-none fixed left-1/2 top-3 w-max max-w-[90vw] -translate-x-1/2 rounded-lg border border-[var(--app-border)] bg-[var(--app-panel)] px-3 py-2 text-xs text-[var(--app-text)] shadow-lg">
      {status.message}
    </div>,
    document.body,
  );
};
