import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import LegalNotices from './LegalNotices';

const state = vi.hoisted(() => ({ admin: true, request: vi.fn() }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ hasRole: () => state.admin }) }));
vi.mock('../lib/website', async importOriginal => ({ ...await importOriginal<typeof import('../lib/website')>(), websiteApiUrl: () => 'https://website.example.test/v1/admin/website', websiteRequest: state.request }));

const content = { title: 'Booking terms', introduction: 'Read this before booking', sections: [{ heading: 'Payment', paragraphs: ['Pay securely.'] }] };
const notice = () => ({ id: 'terms', label: 'Booking terms', revision: 0, publishedRevision: null, draft: structuredClone(content), published: null, publishedAt: null, updatedAt: null });
function setup() {
  return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}})}>
    <MemoryRouter initialEntries={['/admin/website/legal/terms']}><Routes><Route path="/admin/website/legal/:noticeId" element={<LegalNotices/>}/><Route path="/admin/features" element={<h1>Features</h1>}/></Routes></MemoryRouter>
  </QueryClientProvider>);
}
beforeEach(() => {
  state.admin = true;
  state.request.mockReset().mockImplementation(async (path: string) => {
    if (path === 'legal') return { notices: [notice()] };
    throw new Error('Unexpected request');
  });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

describe('site-wide legal notice editor', () => {
  it('does not fetch or expose the editor for staff without admin permission', () => {
    state.admin = false;
    setup();
    expect(screen.getByRole('heading', { name: 'Features' })).toBeInTheDocument();
    expect(state.request).not.toHaveBeenCalled();
  });
  it('saves before preview and publishes only after explicit confirmation', async () => {
    setup();
    const title = await screen.findByLabelText('Page title');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    fireEvent.change(title, { target: { value: 'New booking terms' } });
    expect(screen.getByRole('button', { name: 'Preview saved draft' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
    state.request.mockImplementation(async (path: string, _schema: unknown, _method: string, body: any) => {
      if (path.endsWith('/draft')) return { ...notice(), revision: 1, draft: body.content };
      if (path.endsWith('/preview')) return { url: 'https://guest.example.test/legal-preview/snapshot', expiresInSeconds: 900 };
      if (path.endsWith('/publish')) return { ...notice(), revision: 2, publishedRevision: 2, draft: body.content, published: body.content, publishedAt: new Date().toISOString() };
      throw new Error('Unexpected request');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByText('Draft saved. The public notice has not changed.');
    expect(state.request).toHaveBeenCalledWith('legal/terms/draft', expect.anything(), 'PUT', expect.objectContaining({ revision: 0, content: expect.objectContaining({ title: 'New booking terms' }) }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview saved draft' }));
    expect(await screen.findByRole('link', { name: 'Open draft preview' })).toHaveAttribute('target', '_blank');
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await screen.findByText('Published. The public notice now uses this content.');
    expect(window.confirm).toHaveBeenCalled();
    expect(state.request).toHaveBeenCalledWith('legal/terms/publish', expect.anything(), 'PUT', expect.objectContaining({ revision: 1 }));
  });
  it('preserves the entered text after a failed save', async () => {
    setup();
    fireEvent.change(await screen.findByLabelText('Page title'), { target: { value: 'Keep my work' } });
    state.request.mockRejectedValue(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('could not be saved'));
    expect(screen.getByLabelText('Page title')).toHaveValue('Keep my work');
  });
});
