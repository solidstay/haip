import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PageBreadcrumbs from './PageBreadcrumbs';

const scope = vi.hoisted(() => ({ id: 'portfolio' }));
vi.mock('../../context/PropertyContext', () => ({ useProperty: () => ({
  propertyId: scope.id, isPortfolioMode: scope.id === 'portfolio',
  properties: [{ id: 'property-a', name: 'North House' }],
}) }));

beforeEach(() => { scope.id = 'portfolio'; });
describe('portfolio breadcrumbs', () => {
  it('shows the portfolio path to a property detail without changing global scope', () => {
    render(<MemoryRouter initialEntries={['/properties/property-a?propertyId=portfolio']}><PageBreadcrumbs /></MemoryRouter>);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('All propertiesPropertiesNorth House');
    expect(screen.getByRole('link', { name: 'All properties' })).toHaveAttribute('href', '/properties?propertyId=portfolio');
    expect(screen.getByRole('link', { name: 'Properties' })).toHaveAttribute('href', '/properties?propertyId=portfolio');
  });
  it('keeps a direct route back to All properties from a scoped tool', () => {
    scope.id = 'property-a';
    render(<MemoryRouter initialEntries={['/rooms?propertyId=property-a']}><PageBreadcrumbs /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'All properties' })).toHaveAttribute('href', '/properties?propertyId=portfolio');
    expect(screen.getByRole('link', { name: 'North House' })).toHaveAttribute('href', '/properties/property-a?propertyId=property-a');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('All propertiesNorth HouseRooms');
  });
  it('labels property settings and local user scope clearly', () => {
    scope.id = 'property-a';
    render(<MemoryRouter initialEntries={['/settings/users?propertyId=property-a']}><PageBreadcrumbs /></MemoryRouter>);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('All propertiesNorth HouseProperty settingsProperty users');
    expect(screen.getByRole('link', { name: 'All properties' })).toHaveAttribute('href', '/properties?propertyId=portfolio');
  });
});
