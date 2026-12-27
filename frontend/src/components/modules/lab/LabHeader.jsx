import React from 'react';
import { NavLink } from 'react-router-dom';
import { ListTodo, Printer } from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';
import { useLabCounts } from '@/hooks/useLab';
import { cn } from '@/lib/utils';

const SCREENS = [
  { path: '/lab/jobs', label: 'Custom Printing Jobs', short: 'Printing Jobs', icon: Printer, count: 'jobs' },
  { path: '/lab/tasks', label: 'Your Tasks', short: 'Your Tasks', icon: ListTodo, count: 'tasks' },
];

/** Joins the two Printing Lab screens: one tap goes from the jobs to the tasks. */
export default function LabHeader({ subtitle, actions }) {
  const counts = useLabCounts();
  return (
    <>
      <PageHeader eyebrow="Operations" title="Printing Lab" subtitle={subtitle} actions={actions} testId="lab-header" />
      <nav className="grid grid-cols-2 gap-1 rounded-xl border bg-white p-1 sm:w-fit" aria-label="Printing Lab screens">
        {SCREENS.map(({ path, label, short, icon: Icon, count }) => (
          <NavLink
            key={path}
            to={path}
            className={({ isActive }) => cn(
              'flex min-h-10 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold',
              isActive ? 'bg-ink text-white' : 'text-slate-600 hover:bg-slate-100',
            )}
            data-testid={`lab-tab-${count}`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="sm:hidden">{short}</span>
            <span className="hidden sm:inline">{label}</span>
            {counts[count] > 0 && <span className="rounded-full bg-[#c84208] px-1.5 text-[11px] font-bold leading-5 text-white">{counts[count]}</span>}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
