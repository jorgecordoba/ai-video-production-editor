import React, { useEffect, useRef } from 'react';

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

  useEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    const measure = () => {
      const first = grid.firstElementChild as HTMLElement | null;
      if (!first) { grid.style.maxHeight = ''; return; }
      const style = getComputedStyle(grid);
      const rowGap = parseFloat(style.rowGap) || 0;
      const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
      grid.style.maxHeight = `${Math.ceil(first.offsetHeight * rows + rowGap * (rows - 1) + padding)}px`;
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    if (grid.firstElementChild) observer.observe(grid.firstElementChild);
    return () => observer.disconnect();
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
