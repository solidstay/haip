import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Staff from './Staff';

const state = vi.hoisted(() => ({ get: vi.fn(), remove: vi.fn(), accounts: [] as unknown[] }));
vi.mock('../lib/api', () => ({ api: { get: state.get, delete: state.remove } }));
const account = { id: 'staff-1', name: 'Rebecca Mensah', email: 'rebecca@example.invalid', roleKey: 'general_manager', propertyIds: ['property-1'], status: 'disabled', delivery: 'sent', error: null, sentAt: null, acceptedAt: null, identitySync: 'complete', updatedAt: new Date().toISOString() };

beforeEach(() => {
  state.accounts = [{ ...account }];
  state.get.mockReset().mockImplementation(async (path: string) => ({ data: path.endsWith('/options')
    ? { configured: true, canInvitePlatformAdmin: false, properties: [{ id: 'property-1', name: 'Test property' }], roles: [{ key: 'general_manager', name: 'Property manager', permissions: [], allProperties: false }] }
    : state.accounts }));
  state.remove.mockReset().mockImplementation(async () => { state.accounts = []; return { data: { deleted: true } }; });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

describe('staff invitation deletion', () => {
  it('deletes a disabled entry after confirmation and refreshes the list', async () => {
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><Staff /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText('Rebecca Mensah')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete entry' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('sign-in account will be removed'));
    await waitFor(() => expect(state.remove).toHaveBeenCalledWith('/v1/admin/staff/staff-1', expect.anything()));
    expect(await screen.findByText('Your team starts here')).toBeInTheDocument();
  });
  it.each([{ status: 'active', identitySync: 'complete' }, { status: 'disabled', identitySync: 'pending' }])('hides deletion while access or identity revocation remains: %o', async stateOverride => {
    state.accounts = [{ ...account, ...stateOverride }];
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><Staff /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText('Rebecca Mensah')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete entry' })).not.toBeInTheDocument();
  });
});
