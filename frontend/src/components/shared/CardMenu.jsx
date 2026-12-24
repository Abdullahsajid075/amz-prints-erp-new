import React from 'react';
import { MoreVertical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

/**
 * Three-dot menu that holds a card's or row's actions.
 *
 * `groups` is a list of { label?, items }. An item is
 * { label, icon, onSelect, hint?, danger?, disabled?, iconClass?, testId? }.
 * Falsy items and empty groups are skipped, so callers can write `condition && {...}`.
 * `hint` is a short note beside the name: what it prints, or why it is unavailable.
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
          variant="ghost"
          className={cn('h-8 w-8 shrink-0 rounded-lg text-slate-600 data-[state=open]:bg-accent', className)}
          aria-label={`Options for ${name || 'this item'}`}
          title="Options"
          data-testid={testId}
        >
          <MoreVertical className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        collisionPadding={8}
        className="w-64 max-w-[calc(100vw_-_1rem)] rounded-xl p-1.5"
      >
        {shown.map((group, index) => (
          <React.Fragment key={group.label || index}>
            {index > 0 && <DropdownMenuSeparator />}
            {group.label && (
              <DropdownMenuLabel className="px-2 pb-0.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {group.label}
              </DropdownMenuLabel>
            )}
            {group.items.map(({ label, icon: Icon, onSelect, hint, danger, disabled, iconClass, testId: itemTestId }) => (
              <DropdownMenuItem
                key={label}
                disabled={disabled}
                onSelect={onSelect}
                className={cn('min-h-9 cursor-pointer rounded-lg', danger && 'text-red-700 focus:bg-red-50 focus:text-red-800')}
                data-testid={itemTestId}
              >
                <Icon className={danger ? undefined : (iconClass || 'text-slate-500')} />
                <span className="shrink-0 font-medium">{label}</span>
                {hint && <span className="ml-auto min-w-0 truncate pl-2 text-right text-[11px] text-slate-500">{hint}</span>}
              </DropdownMenuItem>
            ))}
          </React.Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
