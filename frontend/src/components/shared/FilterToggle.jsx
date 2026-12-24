import React, { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';

/**
 * Sits inside a search box and, on phones, shows or hides the filters beside it: everything
 * marked `erp-filter-more` in the same `erp-filters` block. Not shown on larger screens.
 */
export default function FilterToggle({ active = false }) {
  const [open, setOpen] = useState(false);
  return (
    <button
      type="button"
      className="erp-filter-toggle"
      aria-expanded={open}
      aria-label={open ? 'Hide filters' : 'Show filters and sorting'}
      data-active={active || undefined}
      onClick={() => setOpen((shown) => !shown)}
      data-testid="filter-toggle"
    >
      <SlidersHorizontal className="h-[18px] w-[18px]" />
    </button>
  );
}
