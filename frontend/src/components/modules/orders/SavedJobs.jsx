import React, { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { jobTemplatesAPI } from '@/services/api';
import { jobProblem } from '@/utils/jobCosting';
import { templateRows } from '@/utils/jobTemplates';
import { BookmarkPlus, Bookmark, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

const LINK = 'h-8 max-md:h-10 text-[#a73206] hover:bg-orange-50 hover:text-[#a73206]';
const messageOf = (err, fallback) => err?.response?.data?.message || fallback;
const matches = (template, search) => {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const all = `${template.name} ${template.note} ${template.size}`.toLowerCase();
  return words.every((word) => all.includes(word));
};

function useTemplates(open) {
  const [state, setState] = useState({ list: null, failed: false });
  useEffect(() => {
    if (!open) return undefined;
    let gone = false;
    setState({ list: null, failed: false });
    jobTemplatesAPI.getAll()
      .then(({ data }) => { if (!gone) setState({ list: Array.isArray(data) ? data : [], failed: false }); })
      .catch(() => { if (!gone) setState({ list: null, failed: true }); });
    return () => { gone = true; };
  }, [open]);
  return [state, (list) => setState({ list, failed: false })];
}

/** Button and list to fill a print job from a saved one. */
export function UseSavedJob({ quantity, onUse, testId }) {
  const quantityId = useId();
  const [pieces, setPieces] = useState('');
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [deleting, setDeleting] = useState('');
  const [{ list, failed }, setList] = useTemplates(open);
  const shown = (list || []).filter((t) => matches(t, search));

  const remove = async (template) => {
    if (!window.confirm(`Delete the saved job ${template.name}? Orders already made stay as they are.`)) return;
    setDeleting(template.id);
    try {
      const { data } = await jobTemplatesAPI.delete(template.id);
      setList(data);
    } catch (err) {
      toast.error(messageOf(err, 'Could not delete the saved job'));
    } finally {
      setDeleting('');
    }
  };

  return (
    <>
      <Button type="button" size="sm" variant="outline" className="h-9 max-md:h-11 border-orange-300 text-[#a73206] hover:bg-orange-50 hover:text-[#a73206]" onClick={() => { setSearch(''); setPieces(quantity || ''); setOpen(true); }} data-testid={`${testId}-use-saved`}>
        <Bookmark className="mr-1.5 h-4 w-4" />Use a saved job
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Saved jobs</DialogTitle>
            <DialogDescription>Write how many you need this time, then choose the job. Its products and services fill in for that quantity.</DialogDescription>
          </DialogHeader>
          {list?.length > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-[#FFF6ED] px-3 py-2">
              <Label htmlFor={quantityId}>Quantity for this order</Label>
              <Input id={quantityId} className="w-32 bg-white text-right" type="number" min="0" step="any" value={pieces} onChange={(e) => setPieces(e.target.value)} placeholder="As saved" data-testid="saved-job-quantity" />
            </div>
          )}
          {list?.length > 0 && <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a saved job" aria-label="Search a saved job" data-testid="saved-job-search" />}
          {!list && !failed && <p className="py-4 text-center text-sm text-gray-600">Loading…</p>}
          {failed && <p className="py-4 text-center text-sm text-red-700">The saved jobs did not load. Close this and try again.</p>}
          {list && !shown.length && (
            <p className="py-4 text-center text-sm text-gray-600">
              {list.length ? 'No saved job has this name.' : 'No job is saved yet. Fill in a print job, then press Save this job below it.'}
            </p>
          )}
          {shown.length > 0 && (
            <ul className="max-h-[50vh] divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200">
              {shown.map((t) => (
                <li key={t.id} className="flex items-center">
                  <button type="button" className="min-w-0 flex-1 px-3 py-2.5 text-left hover:bg-orange-50" onClick={() => { onUse(t, pieces); setOpen(false); }} data-testid={`saved-job-${t.id}`}>
                    <span className="block font-semibold text-gray-900">{t.name}</span>
                    <span className="block text-xs text-gray-600">{[`Saved for ${t.quantity}`, t.size, [...t.materials, ...t.services].map((row) => row.name).join(', ')].filter(Boolean).join(' · ')}</span>
                  </button>
                  <Button type="button" size="icon" variant="ghost" className="mr-1 h-10 w-10 shrink-0" aria-label={`Delete ${t.name}`} disabled={deleting === t.id} onClick={() => remove(t)}>
                    <Trash2 className="h-4 w-4 text-red-600" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Button and window to keep a print job for next time. */
export function SaveJob({ job, testId }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [rows, setRows] = useState({ materials: [], services: [] });
  const [{ list }] = useTemplates(open);
  const existing = (list || []).find((t) => t.name.toLowerCase() === name.trim().toLowerCase());

  const start = () => {
    const problem = jobProblem(job);
    if (problem) {
      toast.error(problem);
      return;
    }
    setName(job.name.trim().slice(0, 120));
    setRows(templateRows(job));
    setOpen(true);
  };

  const setFixed = (kind, index, fixed) => setRows((prev) => ({ ...prev, [kind]: prev[kind].map((row, i) => (i === index ? { ...row, fixed } : row)) }));

  const save = async () => {
    if (!name.trim()) {
      toast.error('Write a name for the saved job');
      return;
    }
    setSaving(true);
    try {
      await jobTemplatesAPI.save({ name: name.trim(), note: job.name, size: job.size, quantity: job.quantity, ...rows, replace: !!existing });
      toast.success(`${name.trim()} saved. Next time press Use a saved job.`);
      setOpen(false);
    } catch (err) {
      toast.error(messageOf(err, 'Could not save the job'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button type="button" size="sm" variant="ghost" className={LINK} onClick={start} data-testid={`${testId}-save-job`}>
        <BookmarkPlus className="mr-1.5 h-4 w-4" />Save this job for next time
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Save this job</DialogTitle>
            <DialogDescription>Saved for {Number(job.quantity) || 0} pieces, without the customer or discount. Next time the rates are the ones in the product list that day.</DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor={id}>Name *</Label>
            <Input id={id} className="mt-1" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Letterhead A4" data-testid="saved-job-name" />
            {existing && <p className="mt-1 text-xs font-semibold text-amber-800">A saved job already has this name. Saving replaces it.</p>}
          </div>
          <div>
            <p className="text-sm font-semibold">When the quantity changes</p>
            <ul className="mt-1 max-h-[40vh] divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200">
              {['materials', 'services'].flatMap((kind) => rows[kind].map((row, index) => (
                <li key={`${kind}-${index}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0 break-words">{row.name}: {row.quantity}</span>
                  <select className="h-9 rounded-md border bg-white px-2 text-xs" aria-label={`${row.name}, when the quantity changes`} value={row.fixed ? 'same' : 'change'} onChange={(e) => setFixed(kind, index, e.target.value === 'same')} data-testid={`saved-${kind}-${index}`}>
                    <option value="change">Changes with it</option>
                    <option value="same">Stays the same</option>
                  </select>
                </li>
              )))}
            </ul>
          </div>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
            <Button type="button" className="text-white" style={{ backgroundColor: '#c84208' }} disabled={saving || !list} onClick={save} data-testid="saved-job-save">{saving ? 'Saving…' : existing ? 'Replace saved job' : 'Save job'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
