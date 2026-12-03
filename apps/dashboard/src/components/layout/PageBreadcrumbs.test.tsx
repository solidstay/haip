import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import PageBreadcrumbs from './PageBreadcrumbs';

vi.mock('../../context/PropertyContext', () => ({ useProperty: () => ({
  propertyId: 'portfolio', isPortfolioMode: true,
  properties: [{ id: 'property-a', name: 'North House' }],
}) }));

describe('portfolio breadcrumbs', () => {
  it('shows the portfolio path to a property detail without changing global scope', () => {
    render(<MemoryRouter initialEntries={['/properties/property-a?propertyId=portfolio']}><PageBreadcrumbs /></MemoryRouter>);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('All propertiesPropertiesNorth House');
    expect(screen.getByRole('link', { name: 'All properties' })).toHaveAttribute('href', '/properties?propertyId=portfolio');
    expect(screen.getByRole('link', { name: 'Properties' })).toHaveAttribute('href', '/properties?propertyId=portfolio');
  });
});
