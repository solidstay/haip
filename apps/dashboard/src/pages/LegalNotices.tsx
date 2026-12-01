import { useEffect, useState } from 'react';
import { Link, Navigate, useBeforeUnload, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ExternalLink } from 'lucide-react';
import { z } from 'zod';
import { useAuth } from '../context/AuthContext';
import { websiteApiUrl, websiteRequest, WebsiteRequestError, legalNoticeSchema, legalNoticesSchema, type LegalContent, type LegalNotice } from '../lib/website';

const button = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-telivity-light-grey focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-telivity-teal disabled:opacity-50 disabled:cursor-not-allowed';
const field = 'mt-2 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-telivity-navy focus:border-telivity-teal focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-telivity-teal';
const key = ['legal-notices'];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export default function LegalNotices() {
  const { hasRole } = useAuth();
  const { t } = useTranslation();
  const { noticeId } = useParams();
  const enabled = hasRole('admin') && Boolean(websiteApiUrl());
  const query = useQuery({ queryKey: key, queryFn: () => websiteRequest('legal', legalNoticesSchema), enabled, staleTime: 0, retry: false, refetchOnWindowFocus: false });
  const [dirty, setDirty] = useState(false);
  useBeforeUnload(event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
  if (!enabled) return <Navigate to="/admin/features" replace />;
  const selected = query.data?.notices.find(notice => notice.id === noticeId) ?? query.data?.notices[0];
  return <section>
    <h1 className="text-2xl font-semibold text-telivity-navy">{t('legalNotices.title', { defaultValue: 'Legal notices' })}</h1>
    <p className="mt-3 max-w-prose text-telivity-slate">Site-wide booking terms and privacy notice. Save a draft, preview it, then publish when its wording and operational claims are ready. These notices do not belong to a property.</p>
    {query.isLoading ? <p role="status" className="mt-6">Loading notices…</p> : query.isError ? <div role="alert" className="mt-6"><p>Notices could not be loaded.</p><button className={button + ' mt-3'} onClick={() => query.refetch()}>Retry</button></div> : selected ? <div className="mt-8 grid gap-8 md:grid-cols-[160px_minmax(0,1fr)]">
      <nav aria-label="Legal notices" className="flex flex-wrap content-start gap-1 md:flex-col">{query.data!.notices.map(notice => <Link key={notice.id} to={`/admin/website/legal/${notice.id}`} aria-current={notice.id === selected.id ? 'page' : undefined}
        onClick={event => { if (dirty && notice.id !== selected.id && !window.confirm('Discard unsaved changes?')) event.preventDefault(); }}
        className={`flex min-h-[44px] items-center rounded-lg px-3 py-2 text-sm font-medium ${notice.id === selected.id ? 'bg-blue-50 text-telivity-navy' : 'text-telivity-slate hover:bg-gray-100'}`}>{notice.label}</Link>)}</nav>
      <NoticeEditor key={selected.id} notice={selected} onDirty={setDirty} />
    </div> : <p role="status" className="mt-6">No legal notices are available.</p>}
  </section>;
}

function NoticeEditor({ notice, onDirty }: { notice: LegalNotice; onDirty: (dirty: boolean) => void }) {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(notice);
  const [draft, setDraft] = useState<LegalContent>(() => structuredClone(notice.draft));
  const [previewUrl, setPreviewUrl] = useState<string>();
  const dirty = !same(draft, saved.draft);
  const unpublished = !saved.published || !same(saved.draft, saved.published);
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);
  const save = useMutation({
    mutationFn: (publish: boolean) => websiteRequest(`legal/${notice.id}/${publish ? 'publish' : 'draft'}`, legalNoticeSchema, 'PUT', { revision: saved.revision, content: draft }),
    onSuccess: next => {
      setSaved(next); setDraft(structuredClone(next.draft)); setPreviewUrl(undefined);
      queryClient.setQueryData(key, (current: { notices: LegalNotice[] } | undefined) => current && ({ notices: current.notices.map(item => item.id === next.id ? next : item) }));
    },
  });
  const preview = useMutation({
    mutationFn: () => websiteRequest(`legal/${notice.id}/preview`, z.object({ url: z.string().url(), expiresInSeconds: z.number() }), 'POST'),
    onSuccess: result => setPreviewUrl(result.url),
  });
  const busy = save.isPending || preview.isPending;
  const stale = save.error instanceof WebsiteRequestError && save.error.status === 409;
  const denied = save.error instanceof WebsiteRequestError && [401,403].includes(save.error.status);
  function change(content: LegalContent) { setDraft(content); setPreviewUrl(undefined); save.reset(); preview.reset(); }
  const status = dirty ? 'Unsaved changes' : unpublished ? 'Saved draft; public notice unchanged' : `Published revision ${saved.publishedRevision}`;
  return <form className="min-w-0" onSubmit={event => { event.preventDefault(); save.mutate(false); }}>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold text-telivity-navy">{notice.label}</h2><p role="status" className="text-sm text-telivity-slate">{status}</p></div>
    {notice.id === 'privacy' && <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">Review any stated retention periods against the actual deletion and backup policy before publishing. The initial text includes proposed periods for review.</p>}
    <fieldset disabled={busy} className="mt-6 space-y-6"><legend className="sr-only">{notice.label} draft</legend>
      <div><label htmlFor="legal-title" className="text-sm font-medium text-telivity-navy">Page title</label><input id="legal-title" className={field} required maxLength={160} value={draft.title} onChange={event => change({ ...draft, title: event.target.value })} /></div>
      <div><label htmlFor="legal-intro" className="text-sm font-medium text-telivity-navy">Introduction</label><textarea id="legal-intro" className={field} required maxLength={1500} rows={5} value={draft.introduction} onChange={event => change({ ...draft, introduction: event.target.value })} /></div>
      <div><h3 className="text-lg font-semibold text-telivity-navy">Sections</h3><p className="mt-2 text-sm text-telivity-slate">Use plain text. Each paragraph is shown separately on the public page.</p>
        {draft.sections.map((section, index) => <section key={index} aria-label={`Section ${index + 1}`} className="mt-4 space-y-4 rounded-lg border border-gray-200 p-4">
          <div><label htmlFor={`section-${index}-heading`} className="text-sm font-medium text-telivity-navy">Section {index + 1} heading</label><input id={`section-${index}-heading`} className={field} required maxLength={160} value={section.heading} onChange={event => change({ ...draft, sections: draft.sections.map((item, position) => position === index ? { ...item, heading: event.target.value } : item) })} /></div>
          {section.paragraphs.map((paragraph, paragraphIndex) => <div key={paragraphIndex}><label htmlFor={`section-${index}-paragraph-${paragraphIndex}`} className="text-sm font-medium text-telivity-navy">Paragraph {paragraphIndex + 1}</label><textarea id={`section-${index}-paragraph-${paragraphIndex}`} className={field} required maxLength={3000} rows={5} value={paragraph} onChange={event => change({ ...draft, sections: draft.sections.map((item, position) => position === index ? { ...item, paragraphs: item.paragraphs.map((value, i) => i === paragraphIndex ? event.target.value : value) } : item) })} />
            {section.paragraphs.length > 1 && <button type="button" className={button + ' mt-2'} onClick={() => change({ ...draft, sections: draft.sections.map((item, position) => position === index ? { ...item, paragraphs: item.paragraphs.filter((_, i) => i !== paragraphIndex) } : item) })}>Remove paragraph {paragraphIndex + 1}</button>}</div>)}
          {section.paragraphs.length < 10 && <button type="button" className={button} onClick={() => change({ ...draft, sections: draft.sections.map((item, position) => position === index ? { ...item, paragraphs: [...item.paragraphs, ''] } : item) })}>Add paragraph</button>}
          {draft.sections.length > 1 && <button type="button" className={button} onClick={() => change({ ...draft, sections: draft.sections.filter((_, position) => position !== index) })}>Remove section {index + 1}</button>}
        </section>)}
        {draft.sections.length < 20 && <button type="button" className={button + ' mt-4'} onClick={() => change({ ...draft, sections: [...draft.sections, { heading: '', paragraphs: [''] }] })}>Add section</button>}
      </div>
      <div className="border-t border-gray-200 pt-5"><div className="flex flex-wrap gap-3">
        <button type="submit" disabled={!dirty || busy || stale} className={button}>{save.isPending ? 'Saving…' : 'Save draft'}</button>
        <button type="button" disabled={dirty || busy} className={button} onClick={() => preview.mutate()}>Preview saved draft</button>
        <button type="button" disabled={dirty || !unpublished || busy || stale} className={button + ' border-transparent bg-telivity-teal text-white hover:bg-telivity-teal/90'} onClick={() => { if (window.confirm(`Publish ${notice.label} to the public website?`)) save.mutate(true); }}>Publish</button>
      </div>
        <p className="mt-3 text-sm text-telivity-slate">Publishing replaces the site-wide notice. Previous revisions remain in the audit history.</p>
        {save.isSuccess && <p role="status" className="mt-3 text-sm text-telivity-slate">{save.variables ? 'Published. The public notice now uses this content.' : 'Draft saved. The public notice has not changed.'}</p>}
        {save.isError && <div role="alert" className="mt-3 text-sm text-red-700"><p>{stale ? 'Another administrator changed this notice. Reload before saving.' : denied ? 'Your staff access is no longer authorised.' : 'The notice could not be saved. Check required fields and try again.'}</p>{stale && <button type="button" className={button + ' mt-2'} onClick={() => { if (window.confirm('Discard unsaved changes and reload?')) window.location.reload(); }}>Reload</button>}</div>}
        {preview.isError && <p role="alert" className="mt-3 text-sm text-red-700">Preview could not be created.</p>}
        {previewUrl && <a href={previewUrl} target="_blank" rel="noopener noreferrer" className={button + ' mt-4'}>Open draft preview <ExternalLink size={16} aria-hidden="true" /></a>}
      </div>
    </fieldset>
  </form>;
}
