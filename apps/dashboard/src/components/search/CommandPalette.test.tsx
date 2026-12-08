import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/helpers';
import { api } from '../../lib/api';
import CommandPalette from './CommandPalette';

const session = vi.hoisted(() => ({ admin: true, propertyId: 'portfolio' }));

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    hasRole: (role: string) => role === 'admin' && session.admin,
    hasPermission: (permission: string) => permission === 'settings.manage' && session.admin,
  }),
}));
vi.mock('../../context/PropertyContext', () => ({
  useProperty: () => ({
    propertyId: session.propertyId,
    isPortfolioMode: session.propertyId === 'portfolio',
    properties: [
      { id: 'a', name: 'North House', code: 'NH' },
      { id: 'b', name: 'East Apartments', code: 'EA' },
    ],
  }),
}));
vi.mock('../../context/DashboardFeaturesContext', () => ({
  useDashboardFeatures: () => ({ hasFeature: () => false, showLink: (href: string) => !href.startsWith('/settings/webhooks') }),
}));
vi.mock('../../lib/api', () => ({ api: { get: vi.fn() } }));

function search(query: string) {
  const close = vi.fn();
  renderWithProviders(<CommandPalette open onClose={close} />);
  const dialog = within(screen.getByRole('dialog', { name: 'Search' }));
  const input = dialog.getByRole('textbox', { name: 'Search' });
  fireEvent.change(input, { target: { value: query } });
  return { dialog, input, close };
}

describe('dashboard search', () => {
  beforeEach(() => {
    session.admin = true;
    session.propertyId = 'portfolio';
    vi.mocked(api.get).mockReset().mockResolvedValue({ data: [] });
    window.history.replaceState({}, '', '/');
  });

  it('finds another property by code from a selected property and preserves the scope', () => {
    session.propertyId = 'a';
    const { dialog, input, close } = search(' ea ');
    expect(dialog.getByRole('button', { name: /East Apartments/ })).toBeVisible();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(window.location.pathname + window.location.search).toBe('/properties/b?propertyId=a');
    expect(close).toHaveBeenCalledOnce();
  });

  it('finds settings and hides disabled options', () => {
    const { dialog } = search('settings');
    expect(dialog.getByRole('button', { name: 'Page Settings' })).toBeVisible();
    expect(dialog.getByRole('button', { name: /Staff access/ })).toBeVisible();
    expect(dialog.queryByRole('button', { name: /Webhooks/ })).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: /Booking Engine/i }));
    expect(window.location.pathname + window.location.search).toBe('/settings/booking-engine?propertyId=portfolio');
  });

  it('keeps admin settings out of staff search', () => {
    session.admin = false;
    const { dialog } = search('settings');
    expect(dialog.getByRole('button', { name: 'Page Settings' })).toBeVisible();
    expect(dialog.queryByRole('button', { name: /Staff access|Admin features|Booking engine/i })).toBeNull();
  });

  it('opens the filtered properties hub for staff without editor permission', () => {
    session.admin = false;
    const { dialog } = search('north house');
    fireEvent.click(dialog.getByRole('button', { name: /North House/ }));
    expect(window.location.pathname + window.location.search).toBe('/properties?q=North%20House&propertyId=portfolio');
  });

  it('keeps property results available if the record search fails', async () => {
    vi.mocked(api.get).mockImplementation(async path => {
      if (path === '/v1/search/portfolio') throw new Error('unavailable');
      return { data: [] };
    });
    const { dialog } = search('north');
    expect(await dialog.findByText('Some search results could not be loaded.')).toBeVisible();
    expect(dialog.getByRole('button', { name: /North House/ })).toBeVisible();
  });

  it('uses the scoped record search and opens the returned result', async () => {
    session.propertyId = 'a';
    vi.mocked(api.get).mockImplementation(async path => ({
      data: path === '/v1/search'
        ? [{ type: 'reservation', id: 'r', propertyId: 'a', title: 'REF123', href: '/reservations?propertyId=a&reservationId=r' }]
        : [],
    }));
    const { dialog, input } = search('REF123');
    await waitFor(() => expect(api.get).toHaveBeenCalledWith(
      '/v1/search', expect.objectContaining({ params: { q: 'REF123', propertyId: 'a' } }),
    ));
    const result = await dialog.findByRole('button', { name: /REF123/ });
    fireEvent.change(input, { target: { value: 'REF124' } });
    expect(result).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'REF123' } });
    fireEvent.click(await dialog.findByRole('button', { name: /REF123/ }));
    expect(window.location.search).toBe('?propertyId=a&reservationId=r');
  });
});
