import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PageBreadcrumbs from './PageBreadcrumbs';

const scope = vi.hoisted(() => ({ id: 'portfolio' }));
vi.mock('../../context/PropertyContext', () => ({ useProperty: () => ({
  propertyId: scope.id,
  properties: [{ id: 'property-a', name: 'North House' }],
}) }));

function open(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><PageBreadcrumbs /></MemoryRouter>);
}

beforeEach(() => { scope.id = 'portfolio'; });
describe('contextual breadcrumbs', () => {
  it('links a property detail to the Properties list that opens it', () => {
    open('/properties/property-a?propertyId=portfolio');
    const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(breadcrumb).toHaveTextContent('PropertiesNorth House');
    expect(screen.getByRole('link', { name: 'Properties' })).toHaveAttribute('href', '/properties?propertyId=portfolio');
    expect(screen.queryByRole('link', { name: 'All properties' })).not.toBeInTheDocument();
  });
  it('does not invent a property ancestor for top-level tools', () => {
    scope.id = 'property-a';
    open('/rate-plans?propertyId=property-a');
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).not.toBeInTheDocument();
  });
  it('shows the list as parent for a rate plan detail', () => {
    scope.id = 'property-a';
    open('/rate-plans/plan-a?propertyId=property-a');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('Rate plansRate plan details');
    expect(screen.getByRole('link', { name: 'Rate plans' })).toHaveAttribute('href', '/rate-plans?propertyId=property-a');
    expect(screen.queryByRole('link', { name: 'North House' })).not.toBeInTheDocument();
  });
  it('uses the property page as parent for booking engine settings', () => {
    scope.id = 'property-a';
    open('/settings/booking-engine?propertyId=property-a');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('North HouseBooking engine');
    expect(screen.getByRole('link', { name: 'North House' })).toHaveAttribute('href', '/properties/property-a?propertyId=property-a');
  });
  it('does not invent a Settings index for local users', () => {
    scope.id = 'property-a';
    open('/settings/users?propertyId=property-a');
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).not.toBeInTheDocument();
  });
  it('preserves the portfolio scope when returning from a guest detail', () => {
    open('/guests/guest-a?propertyId=portfolio');
    expect(screen.getByRole('link', { name: 'Guests' })).toHaveAttribute('href', '/guests?propertyId=portfolio');
  });
});
