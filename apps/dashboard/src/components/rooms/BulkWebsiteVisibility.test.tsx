import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import BulkWebsiteVisibility from './BulkWebsiteVisibility';
import PropertyWebsiteVisibility from '../property/PropertyWebsiteVisibility';
import { api } from '../../lib/api';
let allowed = true;
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ hasPermission: () => allowed }) }));
vi.mock('../../lib/api', () => ({ api: { get: vi.fn(), put: vi.fn() } }));
vi.mock('../property/PropertyEditor', () => ({ errorMessage: (e: Error) => e.message }));
const listings = [{ id: 'one', showOnWebsite: true }, { id: 'two', showOnWebsite: false }];
function open(child: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{child}</QueryClientProvider>);
}
beforeEach(() => { vi.clearAllMocks(); allowed = true; vi.mocked(api.get).mockResolvedValue({ data: { id: 'property', showOnWebsite: true } }); vi.mocked(api.put).mockResolvedValue({ data: {} }); });
describe('website visibility controls', () => {
  it('bulk hides with the displayed snapshot and explicit property scope', async () => {
    open(<BulkWebsiteVisibility propertyId="property" listings={listings} />);
    expect(screen.getByText(/1 of 2/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Hide all rooms' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/v1/rooms/types/website-visibility', { showOnWebsite: false, expectedListings: listings }, { params: { propertyId: 'property' } }));
    expect(await screen.findByText('All room listings hidden.')).toBeVisible();
  });
  it('explains showing previously hidden rooms and supports keyboard use', async () => {
    open(<BulkWebsiteVisibility propertyId="property" listings={listings} />);
    expect(screen.getByText(/Show all includes rooms previously hidden individually/)).toBeVisible();
    screen.getByRole('button', { name: 'Show all rooms' }).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/v1/rooms/types/website-visibility', expect.objectContaining({ showOnWebsite: true }), expect.anything()));
  });
  it('surfaces conflicts without claiming success', async () => {
    vi.mocked(api.put).mockRejectedValue(new Error('Room listings changed. Reload the rooms before saving.'));
    open(<BulkWebsiteVisibility propertyId="property" listings={listings} />);
    await userEvent.click(screen.getByRole('button', { name: 'Hide all rooms' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Reload');
    expect(screen.queryByText('All room listings hidden.')).not.toBeInTheDocument();
  });
  it('disables changes without management permission', async () => {
    allowed = false;
    open(<><BulkWebsiteVisibility propertyId="property" listings={listings} /><PropertyWebsiteVisibility propertyId="property" /></>);
    expect(screen.getByRole('button', { name: 'Hide all rooms' })).toBeDisabled();
    expect(await screen.findByRole('switch', { name: 'Show property on website' })).toBeDisabled();
  });
  it('saves property publication independently and preserves room settings', async () => {
    vi.mocked(api.put).mockImplementation(async () => { vi.mocked(api.get).mockResolvedValue({ data: { id: 'property', showOnWebsite: false } }); return { data: {} }; });
    open(<PropertyWebsiteVisibility propertyId="property" />);
    const control = await screen.findByRole('switch', { name: 'Show property on website' });
    control.focus(); await userEvent.keyboard(' ');
    await waitFor(() => expect(control).not.toBeChecked());
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.put).toHaveBeenCalledWith('/v1/properties/property/website-visibility', { showOnWebsite: false, expectedShowOnWebsite: true });
    expect(screen.getByText(/Individual room settings are kept/)).toBeVisible();
  });
  it('fails visibly when the property cannot be read', async () => {
    vi.mocked(api.get).mockRejectedValue(new Error('offline'));
    open(<PropertyWebsiteVisibility propertyId="property" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });
});
