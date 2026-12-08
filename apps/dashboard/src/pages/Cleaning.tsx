import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, ChevronDown, ClipboardList, Clock, DoorOpen, LogOut, Package, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import Modal from '../components/ui/Modal';

interface CleaningTask {
  id: string;
  propertyId: string;
  propertyName: string;
  unit: string;
  date: string;
  today: string;
  readyBy: string | null;
  sameDay: boolean;
  status: string;
  type: string;
  checklist: { item: string; checked: boolean }[];
  waitingForDeparture: boolean;
  mayConfirmVacant: boolean;
}

interface CleaningWork {
  properties: { id: string; name: string }[];
  tasks: CleaningTask[];
  found: { id: string; tagCode: string; property: string; unit: string | null; description: string; notes: string | null; status: string }[];
}

const primary = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-telivity-teal px-4 py-2 text-sm font-semibold text-white hover:bg-telivity-dark-teal disabled:opacity-50';
const secondary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-telivity-navy hover:bg-telivity-light-grey disabled:opacity-50';
const field = 'min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-telivity-navy';
const dateLabel = (date: string) => new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(date));

const taskTypes: Record<string, string> = {
  checkout: 'Turnover clean', stayover: 'Stayover clean', deep_clean: 'Deep clean',
  turndown: 'Room service', maintenance: 'Maintenance', inspection: 'Inspection',
};

function Job({ task }: { task: CleaningTask }) {
  const client = useQueryClient();
  const [draft, setDraft] = useState<boolean[]>();
  const [dialog, setDialog] = useState<'vacant' | 'item' | 'issue'>();
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [notice, setNotice] = useState('');
  const checked = draft ?? task.checklist.map(item => item.checked);
  const started = task.status === 'in_progress';
  const done = ['completed', 'inspected'].includes(task.status);
  const canStart = task.status === 'assigned' && !task.waitingForDeparture && task.date <= task.today;
  const action = useMutation({
    mutationFn: async (name: 'vacant' | 'start' | 'checklist' | 'complete' | 'found-items' | 'issues') => {
      const url = '/v1/cleaning/tasks/' + task.id + '/' + name;
      const config = { params: { propertyId: task.propertyId }, skipErrorToast: true };
      if (name === 'found-items') return api.post(url, { description, storageLocation: location }, config);
      if (name === 'issues') return api.post(url, { description }, config);
      return api.patch(url, name === 'checklist' || name === 'complete' ? { checked } : {}, config);
    },
    onSuccess: async (_result, name) => {
      await client.invalidateQueries({ queryKey: ['cleaning'] });
      if (name === 'checklist' || name === 'complete') setDraft(undefined);
      setDialog(undefined);
      setDescription('');
      setLocation('');
      setNotice(name === 'issues' ? 'Issue sent to the manager.' : name === 'found-items' ? 'Found item logged.'
        : name === 'checklist' ? 'Checklist saved.' : '');
    },
    onError: () => { void client.invalidateQueries({ queryKey: ['cleaning'] }); },
  });
  const status = done ? (task.status === 'completed' ? 'Awaiting inspection' : 'Complete')
    : started ? 'In progress' : task.waitingForDeparture ? 'Waiting for departure'
      : canStart ? 'Ready to clean' : 'Scheduled';
  const error = action.error as { response?: { data?: { message?: string } } } | null;
  const message = error && (typeof error.response?.data?.message === 'string'
    ? error.response.data.message : 'The update could not be saved. Please try again.');

  function show(next: typeof dialog) {
    action.reset();
    setNotice('');
    setDescription('');
    setLocation('');
    setDialog(next);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (dialog === 'vacant') action.mutate('vacant');
    if (dialog === 'item') action.mutate('found-items');
    if (dialog === 'issue') action.mutate('issues');
  }

  return <article className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="break-words text-sm text-telivity-slate">{task.propertyName}</p>
        <h2 className="break-words text-xl font-bold text-telivity-navy">{task.unit}</h2>
      </div>
      <span className="rounded-lg bg-telivity-teal/10 px-2.5 py-1 text-right text-xs font-semibold text-telivity-dark-teal">{status}</span>
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-telivity-slate">
      <span>{taskTypes[task.type] ?? task.type}</span>
      <span className="inline-flex items-center gap-1.5"><CalendarDays size={15} aria-hidden="true" />{dateLabel(task.date)}</span>
      {task.readyBy && <span className="inline-flex items-center gap-1.5 font-semibold text-telivity-navy">
        <Clock size={15} aria-hidden="true" />Ready by {task.readyBy}
      </span>}
    </div>
    {(started || done) && task.checklist.length > 0 && <details key={done ? 'complete' : 'active'} open={!done} className="group mt-3 border-t border-gray-100">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 py-2 text-sm font-semibold text-telivity-navy">
        Checklist · {checked.filter(Boolean).length}/{task.checklist.length}
        <ChevronDown size={16} className="shrink-0 group-open:rotate-180" aria-hidden="true" />
      </summary>
      <fieldset className="pb-2">
      <legend className="sr-only">Cleaning checklist for {task.unit}</legend>
      {task.checklist.map((item, index) => <label key={index} className="flex min-h-11 items-center gap-3 text-sm text-telivity-navy">
        <input type="checkbox" className="h-5 w-5 shrink-0 rounded accent-telivity-teal" checked={checked[index] ?? false}
          disabled={done || action.isPending} onChange={event => {
            const next = [...checked];
            next[index] = event.target.checked;
            setDraft(next);
          }} />
        {item.item}
      </label>)}
      </fieldset>
    </details>}
    <div className="mt-4 flex flex-wrap gap-2">
      {task.mayConfirmVacant && <button className={primary} onClick={() => show('vacant')}>Confirm vacant</button>}
      {canStart && <button className={primary} disabled={action.isPending} onClick={() => action.mutate('start')}>Start clean</button>}
      {started && <>
        {draft && <button className={secondary} disabled={action.isPending} onClick={() => action.mutate('checklist')}>Save checklist</button>}
        <button className={primary} disabled={action.isPending || checked.some(item => !item)} onClick={() => action.mutate('complete')}>Complete clean</button>
      </>}
      {(started || done) && <button className={secondary} onClick={() => show('item')}><Package size={16} aria-hidden="true" />Log found item</button>}
      <button className={secondary} onClick={() => show('issue')}>Report an issue</button>
    </div>
    {notice && <p className="mt-3 text-sm text-telivity-dark-teal" role="status">{notice}</p>}
    {!dialog && message && <p className="mt-3 text-sm text-red-700" role="alert">{message}</p>}
    {dialog && <Modal open onClose={() => { if (!action.isPending) show(undefined); }} title={dialog === 'vacant' ? 'Confirm vacancy' : dialog === 'item' ? 'Log found item' : 'Report an issue'}>
      <form className="space-y-4" onSubmit={submit}>
        <p className="text-sm text-telivity-slate">{task.propertyName} · {task.unit}</p>
        {dialog === 'vacant' ? <p className="text-sm text-telivity-navy">Confirm the guest has left and the unit is free to clean.</p> : <>
          <label className="block text-sm font-medium text-telivity-navy">
            {dialog === 'item' ? 'Item description' : 'What happened?'}
            <textarea className={field + ' mt-1'} rows={3} value={description} required
              maxLength={dialog === 'item' ? 200 : 500} onChange={event => setDescription(event.target.value)} />
          </label>
          {dialog === 'item' && <label className="block text-sm font-medium text-telivity-navy">
            Where did you leave it?
            <input className={field + ' mt-1'} value={location} required maxLength={250} onChange={event => setLocation(event.target.value)} />
          </label>}
        </>}
        {message && <p className="text-sm text-red-700" role="alert">{message}</p>}
        <button className={primary + ' w-full'} type="submit"
          disabled={action.isPending || (dialog !== 'vacant' && !description.trim()) || (dialog === 'item' && !location.trim())}>
          {action.isPending ? 'Saving…' : dialog === 'vacant' ? 'Guest has left' : dialog === 'item' ? 'Log item' : 'Send to manager'}
        </button>
      </form>
    </Modal>}
  </article>;
}

export default function Cleaning() {
  const { logout, user } = useAuth();
  const firstName = user?.name?.trim().split(/\s+/)[0];
  const [tab, setTab] = useState<'tasks' | 'found'>('tasks');
  const [period, setPeriod] = useState<'today' | 'upcoming'>('today');
  const [property, setProperty] = useState('');
  const work = useQuery({
    queryKey: ['cleaning'],
    queryFn: async (): Promise<CleaningWork> => (await api.get('/v1/cleaning', {
      params: { propertyId: undefined }, skipErrorToast: true, isSilentPoll: true,
    })).data,
    refetchInterval: 12_000,
    retry: false,
  });
  const jobs = (work.data?.tasks ?? []).filter(task => (!property || task.propertyId === property) &&
    (period === 'today' ? task.date <= task.today : task.date > task.today))
    .sort((a, b) => Number(b.sameDay) - Number(a.sameDay) || a.date.localeCompare(b.date) ||
      (a.readyBy ?? '99:99').localeCompare(b.readyBy ?? '99:99') || a.propertyName.localeCompare(b.propertyName));
  return <div className="min-h-screen bg-telivity-light-grey/40 text-telivity-navy">
    <header className="border-b border-gray-200 bg-white">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold"><Sparkles size={21} className="shrink-0 text-telivity-teal" aria-hidden="true" />Housekeeping</h1>
          {firstName && <p className="mt-0.5 break-words text-sm text-telivity-slate">Hello, {firstName}</p>}
        </div>
        <button className={secondary} onClick={logout}><LogOut size={15} aria-hidden="true" />Sign out</button>
      </div>
    </header>
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-5 sm:px-6">
      <nav className="flex gap-2" aria-label="Housekeeping views">
        <button className={tab === 'tasks' ? primary : secondary} aria-pressed={tab === 'tasks'} onClick={() => setTab('tasks')}>
          <ClipboardList size={16} className="mr-1.5" aria-hidden="true" />Tasks
        </button>
        <button className={tab === 'found' ? primary : secondary} aria-pressed={tab === 'found'} onClick={() => setTab('found')}>
          <Package size={16} className="mr-1.5" aria-hidden="true" />Lost &amp; Found
        </button>
      </nav>
      {work.isPending && <p role="status">Loading your work…</p>}
      {work.isError && <div role="alert" className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
        <p>{work.error && 'response' in work.error && (work.error as { response?: { status?: number } }).response?.status === 403
          ? 'Use a staff account with cleaning access to see assigned jobs.' : 'Your work could not be loaded.'}</p>
        <button className={secondary} onClick={() => void work.refetch()}>Try again</button>
      </div>}
      {work.data && (tab === 'tasks' ? <>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex gap-2" aria-label="Task period">
            <button className={period === 'today' ? primary : secondary} aria-pressed={period === 'today'} onClick={() => setPeriod('today')}>Today</button>
            <button className={period === 'upcoming' ? primary : secondary} aria-pressed={period === 'upcoming'} onClick={() => setPeriod('upcoming')}>Upcoming</button>
          </div>
          {work.data.properties.length > 1 && <label className="ml-auto block w-full text-sm font-medium sm:w-56">
            Property
            <select className={field + ' mt-1'} value={property} onChange={event => setProperty(event.target.value)}>
              <option value="">All my properties</option>
              {work.data.properties.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>}
        </div>
        {jobs.length ? <div className="space-y-3">{jobs.map(task => <Job key={task.id} task={task} />)}</div>
          : <p className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white p-5 text-sm" role="status">
            <DoorOpen size={18} aria-hidden="true" />{period === 'today' ? 'No jobs assigned for today.' : 'No upcoming jobs assigned.'}
          </p>}
      </> : work.data.found.length ? <ul className="space-y-3">
        {work.data.found.map(item => <li key={item.id} className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-sm text-telivity-slate">{item.property}{item.unit ? ' · ' + item.unit : ''}</p>
          <h2 className="break-words font-semibold">{item.description}</h2>
          {item.notes && <p className="mt-1 break-words text-sm">{item.notes}</p>}
          <p className="mt-2 text-xs capitalize text-telivity-slate">{item.tagCode} · {item.status}</p>
        </li>)}
      </ul> : <p className="rounded-xl border border-gray-200 bg-white p-5 text-sm">Items you log from your tasks appear here.</p>)}
    </main>
  </div>;
}
