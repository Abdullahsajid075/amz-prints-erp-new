import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

/** A menu with more options than this keeps its named groups closed, so that it stays short. */
const LONG_MENU = 7;

/** On a short screen the opened options would start below the edge of the menu. */
const showWhole = (element) => element?.scrollIntoView({ block: 'nearest' });

function MenuItem({ item, inset }) {
  const { label, icon: Icon, onSelect, hint, danger, disabled, iconClass, testId } = item;
  return (
    <DropdownMenuItem
      disabled={disabled}
      onSelect={onSelect}
      className={cn('min-h-9 cursor-pointer rounded-lg', inset && 'pl-3', danger && 'text-red-700 focus:bg-red-50 focus:text-red-800')}
      data-testid={testId}
    >
      <Icon className={danger ? undefined : (iconClass || 'text-slate-500')} />
      <span className="shrink-0 font-medium">{label}</span>
      {hint && <span className="ml-auto min-w-0 truncate pl-2 text-right text-[11px] text-slate-500">{hint}</span>}
    </DropdownMenuItem>
  );
}

function MenuGroups({ groups }) {
  const [open, setOpen] = useState('');
  const long = groups.reduce((count, group) => count + group.items.length, 0) > LONG_MENU;
  return groups.map(({ label, icon: Icon, items }, index) => {
    const folds = long && !!label && items.length > 1;
    const expanded = folds && open === label;
    // Folded groups that follow each other read as one block.
    const joined = folds && index > 0 && !!groups[index - 1].label;
    return (
      <React.Fragment key={label || index}>
        {index > 0 && !joined && <DropdownMenuSeparator />}
        {folds && (
          <DropdownMenuItem
            className="min-h-9 cursor-pointer rounded-lg"
            aria-expanded={expanded}
            onSelect={(event) => {
              event.preventDefault();
              setOpen(expanded ? '' : label);
            }}
          >
            {Icon && <Icon className="text-slate-500" />}
            <span className="font-medium">{label}</span>
            <ChevronDown className={cn('ml-auto text-slate-500 transition-transform', expanded && 'rotate-180')} />
          </DropdownMenuItem>
        )}
        {!folds && label && (
          <DropdownMenuLabel className="px-2 pb-0.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            {label}
          </DropdownMenuLabel>
        )}
        {expanded && (
          <div ref={showWhole} className="mb-1 rounded-lg bg-slate-50" role="group" aria-label={label}>
            {items.map((item) => <MenuItem key={item.label} item={item} inset />)}
          </div>
        )}
        {!folds && items.map((item) => <MenuItem key={item.label} item={item} />)}
      </React.Fragment>
    );
  });
}

/**
 * Arrow button that opens a card's or row's actions.
 *
 * `groups` is a list of { label?, icon?, items }. An item is
 * { label, icon, onSelect, hint?, danger?, disabled?, iconClass?, testId? }.
 * Falsy items and empty groups are skipped, so callers can write `condition && {...}`.
 * `hint` is a short note beside the name: what it prints, or why it is unavailable.
 * In a long menu a group with a label opens on a tap; its `icon` shows beside the label.
 */
export default function CardMenu({ name, groups, className, testId }) {
  const shown = groups
    .map((group) => group && { ...group, items: group.items.filter(Boolean) })
    .filter((group) => group && group.items.length);
  if (!shown.length) return null;

  return (
    // Non-modal, because many actions open a dialog or a print window as the menu closes.
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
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
      <DropdownMenuContent
        align="end"
        collisionPadding={8}
        className="w-64 max-w-[calc(100vw_-_1rem)] rounded-xl p-1.5"
      >
        <MenuGroups groups={shown} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
