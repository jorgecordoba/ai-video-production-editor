import React, { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * A CSS grid that is never taller than `rows` rows of its own items; the rest scrolls inside it.
 * Rows are measured from the first item, so it follows the tile size at any window width.
 * The item matching `activeSelector` is scrolled into view when `activeKey` changes.
 */
const RowLimitedGrid: React.FC<{
  rows: number;
  className?: string;
  activeKey?: string | number | null;
  activeSelector?: string;
  testId?: string;
  children: React.ReactNode;
}> = ({ rows, className, activeKey, activeSelector = '[aria-pressed="true"]', testId, children }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const itemCount = React.Children.count(children);

  // Before the first paint: at full height every picture would be near the screen and be read from the disk.
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    // Only the first tile is observed: writing maxHeight on the grid while observing the grid
    // itself re-triggers the observer ("ResizeObserver loop completed with undelivered notifications").
    // The write happens in the next frame and only when the value changes.
    let frame = 0;
    const measure = () => {
      const first = grid.firstElementChild as HTMLElement | null;
      const style = getComputedStyle(grid);
      const rowGap = parseFloat(style.rowGap) || 0;
      const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
      const next = first ? `${Math.ceil(first.offsetHeight * rows + rowGap * (rows - 1) + padding)}px` : '';
      if (grid.style.maxHeight !== next) grid.style.maxHeight = next;
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    const first = grid.firstElementChild;
    if (typeof ResizeObserver === 'undefined' || !first) return () => cancelAnimationFrame(frame);
    const observer = new ResizeObserver(schedule);
    observer.observe(first);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [rows, itemCount]);

  useEffect(() => {
    const grid = ref.current;
    const active = grid?.querySelector<HTMLElement>(activeSelector);
    if (!grid || !active) return;
    const gridRect = grid.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    if (itemRect.top < gridRect.top || itemRect.bottom > gridRect.bottom) {
      grid.scrollBy({ top: itemRect.top - gridRect.top - 8, behavior: 'smooth' });
    }
  }, [activeKey, activeSelector]);

  return <div ref={ref} className={className} data-testid={testId}>{children}</div>;
};

export default RowLimitedGrid;
