import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../test/helpers';
import Settings from './Settings';
vi.mock('../context/PropertyContext', () => ({ useProperty: () => ({ propertyId: 'property-a', properties: [{ id: 'property-a', name: 'North House' }] }) }));
vi.mock('../context/DashboardFeaturesContext', () => ({ useDashboardFeatures: () => ({ hasFeature: () => false }) }));
vi.mock('../components/admin/UserSettings', () => ({ default: () => <p>User administration</p> }));
vi.mock('../components/admin/RolesSettings', () => ({ default: () => <p>Role administration</p> }));
vi.mock('../lib/api', () => ({ api: { get: vi.fn().mockResolvedValue({ data: [] }) } }));
describe('Hidden settings navigation', () => {
  it.each([['users', 'User administration'], ['roles', 'Role administration'], ['webhooks', 'Agent Webhook Subscriptions']])('preserves direct %s links while hiding optional tab buttons', (tab, content) => {
    window.history.replaceState({}, '', `/settings/${tab}?propertyId=property-a`);
    renderWithProviders(<Settings />);
    expect(screen.getByText(content)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'North House' })).toHaveAttribute('href', '/properties/property-a?propertyId=portfolio');
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });
  it('explains the property scope and links administrators to staff access', () => {
    window.history.replaceState({}, '', '/settings/users?propertyId=property-a');
    renderWithProviders(<Settings />);
    expect(screen.getByRole('heading', { name: 'Property users' })).toBeInTheDocument();
    expect(screen.getByText(/Manage accounts and role assignments for North House/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Manage staff across properties' })).toHaveAttribute('href', '/admin/staff');
  });
});
