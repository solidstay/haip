import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import Modal from '../components/ui/Modal';

const secondary = 'min-h-11 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium hover:bg-telivity-light-grey';
const primary = 'min-h-11 rounded-lg bg-telivity-teal px-3 py-2 text-sm font-semibold text-white disabled:opacity-50';

export default function InspectionSettings({ propertyId }: { propertyId: string }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [minutes, setMinutes] = useState('30');
  const queryKey = ['housekeeping', 'inspection-settings', propertyId];
  const query = useQuery({
    queryKey,
    queryFn: async (): Promise<{ delayMinutes: number | null; inspectionRequired: boolean }> =>
      (await api.get('/v1/housekeeping/inspection-settings', { params: { propertyId }, skipErrorToast: true })).data,
    retry: false,
  });
  const save = useMutation({
    mutationFn: () => api.patch('/v1/housekeeping/inspection-settings', { delayMinutes: enabled ? Number(minutes) : null },
      { params: { propertyId }, skipErrorToast: true }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey });
      setOpen(false);
    },
  });
  const data = query.data;
  if (!data) return null;
  const validDelay = Number.isInteger(Number(minutes)) && Number(minutes) >= 1 && Number(minutes) <= 1440;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!enabled || validDelay) save.mutate();
  }

  return <>
    <button className={secondary} onClick={() => {
      save.reset();
      setEnabled(data.delayMinutes !== null);
      setMinutes(String(data.delayMinutes ?? 30));
      setOpen(true);
    }}>Inspection settings{data.delayMinutes !== null ? ' · ' + data.delayMinutes + ' min' : ''}</button>
    <Modal title="Inspection settings" open={open} onClose={() => setOpen(false)} closeDisabled={save.isPending}>
      <form className="space-y-4 text-sm text-telivity-navy" onSubmit={submit}>
        {data.inspectionRequired ? <>
          <label className="flex min-h-11 items-center gap-3 font-semibold">
            <input type="checkbox" className="h-5 w-5 shrink-0 accent-telivity-teal"
              checked={enabled} onChange={event => setEnabled(event.target.checked)} />
            Automatically pass inspections
          </label>
          {enabled && <label className="block font-medium">
            Minutes after the clean is completed
            <input type="number" min={1} max={1440} required value={minutes}
              className="mt-1 block min-h-11 w-full rounded-lg border border-gray-300 px-3 text-base"
              onChange={event => setMinutes(event.target.value)} />
          </label>}
          <p>Applies to cleans awaiting inspection at this property. Units with open maintenance issues stay on hold.</p>
          <button type="submit" className={primary} disabled={save.isPending || (enabled && !validDelay)}>Save inspection settings</button>
        </> : <p>This property marks units guest ready as soon as the clean is completed.</p>}
        {save.isError && <p role="alert" className="text-red-700">Inspection settings could not be saved.</p>}
      </form>
    </Modal>
  </>;
}
