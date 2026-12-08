import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../test/helpers';
import Settings from './Settings';
const scope = vi.hoisted(() => ({ id: 'property-a' }));
vi.mock('../context/PropertyContext', () => ({ useProperty: () => ({ propertyId: scope.id, properties: [{ id: 'property-a', name: 'North House' }] }) }));
vi.mock('../context/DashboardFeaturesContext', () => ({ useDashboardFeatures: () => ({ hasFeature: () => false, showLink: () => true }) }));
vi.mock('../components/admin/UserSettings', () => ({ default: () => <p>User administration</p> }));
vi.mock('../components/admin/RolesSettings', () => ({ default: ({ propertyId }: { propertyId: string }) => <p>Role administration for {propertyId}</p> }));
vi.mock('../lib/api', () => ({ api: { get: vi.fn().mockResolvedValue({ data: [] }) } }));
describe('Settings navigation', () => {
  it.each([['users', 'User administration'], ['roles', 'Role administration for property-a'], ['webhooks', 'Agent Webhook Subscriptions']])('preserves direct %s links', (tab, content) => {
    scope.id = 'property-a';
    window.history.replaceState({}, '', `/settings/${tab}?propertyId=property-a`);
    renderWithProviders(<Settings />);
    expect(screen.getByText(content)).toBeInTheDocument();
  });
  it('describes which accounts belong to a property', () => {
    scope.id = 'property-a';
    window.history.replaceState({}, '', '/settings/users?propertyId=property-a');
    renderWithProviders(<Settings />);
    expect(screen.getByRole('heading', { name: 'Property accounts' })).toBeInTheDocument();
    expect(screen.getByText(/accounts whose home property is North House/)).toBeInTheDocument();
  });
  it('has a general Settings home with a direct Roles entry', () => {
    scope.id = 'portfolio';
    window.history.replaceState({}, '', '/settings?propertyId=portfolio');
    renderWithProviders(<Settings />);
    expect(screen.getByRole('heading', { name: 'Settings', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Roles/ })).toHaveAttribute('href', '/settings/roles?propertyId=portfolio');
    expect(screen.getByRole('link', { name: /Staff access/ })).toHaveAttribute('href', '/admin/staff?propertyId=portfolio');
    expect(screen.getByRole('link', { name: /Admin features/ })).toHaveAttribute('href', '/admin/features?propertyId=portfolio');
    expect(screen.queryByRole('link', { name: /Properties & photos|Property accounts/ })).not.toBeInTheDocument();
  });
  it('lets portfolio admins choose where to manage roles without changing the global scope', async () => {
    scope.id = 'portfolio';
    window.history.replaceState({}, '', '/settings/roles?propertyId=portfolio');
    renderWithProviders(<Settings />);
    expect(screen.getByText('No property selected.')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Property to manage'), 'property-a');
    expect(screen.getByText('Role administration for property-a')).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get('propertyId')).toBe('portfolio');
    expect(new URLSearchParams(window.location.search).get('managePropertyId')).toBe('property-a');
  });
});
