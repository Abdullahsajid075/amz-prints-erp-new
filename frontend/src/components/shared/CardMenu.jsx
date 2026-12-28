import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import BackCloses from '@/components/ui/back-closes';
import { useIsPhone } from '@/hooks/useIsPhone';
import { cn } from '@/lib/utils';

const TONES = {
  orange: 'bg-orange-100 text-[#a73206]',
  blue: 'bg-sky-100 text-sky-800',
  gray: 'bg-slate-200 text-slate-800',
  green: 'bg-green-100 text-green-800',
};

/** One option as a line, for short menus and for deleting or cancelling. */
function Row({ label, icon: Icon, onSelect, hint, danger, disabled, iconClass, testId }) {
  return (
    <DropdownMenuItem
      disabled={disabled}
      onSelect={onSelect}
      className={cn('min-h-10 cursor-pointer rounded-lg', danger && 'text-red-700 focus:bg-red-50 focus:text-red-800')}
      data-testid={testId}
    >
      <Icon className={danger ? undefined : (iconClass || 'text-slate-500')} />
      <span className="shrink-0 font-medium">{label}</span>
      {hint && <span className="ml-auto min-w-0 truncate pl-2 text-right text-[11px] text-slate-500">{hint}</span>}
    </DropdownMenuItem>
  );
}

/** One option as a button with a large icon, three beside each other. */
function Tile({ label, icon: Icon, onSelect, hint, disabled, testId, tone }) {
  return (
    <DropdownMenuItem
      disabled={disabled}
      onSelect={onSelect}
      className="min-w-0 cursor-pointer flex-col justify-start gap-1 rounded-xl px-1 py-1.5 text-center max-md:py-2"
      data-testid={testId}
    >
      <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-xl [&>svg]:h-5 [&>svg]:w-5', TONES[tone] || TONES.gray)}>
        <Icon />
      </span>
      <span className="w-full break-words text-xs font-semibold leading-tight">{label}</span>
      {hint && <span className="w-full break-words text-[11px] leading-tight text-slate-600">{hint}</span>}
    </DropdownMenuItem>
  );
}

/**
 * Arrow button that opens a card's or row's actions.
 *
 * `groups` is a list of { label?, tone?, items }. An item is
 * { label, icon, onSelect, hint?, danger?, disabled?, iconClass?, testId? }.
 * Falsy items and empty groups are skipped, so callers can write `condition && {...}`.
 * A group with a label shows as titled buttons in its `tone` (orange, blue, gray or green), so
 * keep those names to two or three words. A group without one shows as lines.
 * `hint` is a short note with the name: what it prints, or why it is unavailable.
 * On a phone a menu with titled groups opens from the bottom of the screen.
 * `detail` says whose card it is, above the titled buttons.
 */
export default function CardMenu({ name, detail, groups, className, testId }) {
  const [open, setOpen] = useState(false);
  const isPhone = useIsPhone();
  const shown = groups
    .map((group) => group && { ...group, items: group.items.filter(Boolean) })
    .filter((group) => group && group.items.length);
  if (!shown.length) return null;
  const titled = shown.some((group) => group.label);
  const sheet = titled && isPhone;

  return (
    // Non-modal, because many actions open a dialog or a print window as the menu closes.
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      {/* The sheet opens once the finger is lifted. It can come up under the finger, which would press an option. */}
      <DropdownMenuTrigger
        asChild
        onPointerDown={sheet ? (event) => event.preventDefault() : undefined}
        onClick={sheet ? () => setOpen(true) : undefined}
      >
        <Button
          type="button"
          size="icon"
          variant="outline"
          className={cn('group h-8 w-8 shrink-0 rounded-lg text-slate-700 data-[state=open]:border-orange-300 data-[state=open]:bg-orange-50 data-[state=open]:text-[#a73206]', className)}
          aria-label={`Options for ${name || 'this item'}`}
          title="Options"
          data-testid={testId}
        >
          <ChevronDown className="h-4 w-4 transition-transform group-data-[state=open]:rotate-180" />
        </Button>
      </DropdownMenuTrigger>
      {/* Takes the tap that closes the sheet, so that it does not press what is behind. */}
      {sheet && open && createPortal(<div className="fixed inset-0 z-[49] bg-black/50" aria-hidden="true" />, document.body)}
      <DropdownMenuContent
        side={titled && !isPhone ? 'left' : 'bottom'}
        align={titled && !isPhone ? 'start' : 'end'}
        collisionPadding={8}
        className={cn('max-w-[calc(100vw_-_1rem)] rounded-xl p-1.5', titled ? 'w-80' : 'w-64', sheet && 'erp-option-sheet')}
      >
        {sheet && <BackCloses />}
        {titled && (
          <DropdownMenuLabel className="truncate px-2 py-1 text-sm font-bold text-ink">
            {name}{detail && <span className="font-medium text-slate-600"> · {detail}</span>}
          </DropdownMenuLabel>
        )}
        {shown.map((group, index) => (
          <React.Fragment key={group.label || index}>
            {(index > 0 || titled) && <DropdownMenuSeparator />}
            {group.label ? (
              <div role="group" aria-label={group.label}>
                <p className="px-2 pt-0.5 text-xs font-semibold text-slate-600">{group.label}</p>
                <div className="grid grid-cols-3 gap-0.5">
                  {group.items.map((item) => <Tile key={item.label} {...item} tone={group.tone} />)}
                </div>
              </div>
            ) : group.items.map((item) => <Row key={item.label} {...item} />)}
          </React.Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
