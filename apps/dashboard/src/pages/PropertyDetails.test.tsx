import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import PropertyDetails from './PropertyDetails';

vi.mock('../context/PropertyContext', () => ({ useProperty: () => ({
  properties: [{ id: 'property-a', name: 'North House', code: 'NORTH' }], propertiesLoading: false,
}) }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ hasPermission: () => true }) }));
vi.mock('../components/property/PropertyEditor', () => ({ default: ({ propertyId }: { propertyId: string }) => <p>Editing {propertyId}</p> }));

function open(path: string) {
  render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/properties/:id" element={<PropertyDetails />} /><Route path="/properties" element={<p>Property list</p>} /></Routes></MemoryRouter>);
}

describe('property detail scope', () => {
  it('opens the selected property and its settings', () => {
    open('/properties/property-a?propertyId=property-a');
    expect(screen.getByRole('heading', { name: 'North House' })).toBeInTheDocument();
    expect(screen.getByText('Editing property-a')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Booking Engine/ })).toHaveAttribute('href', '/settings/booking-engine?propertyId=property-a');
  });
  it('opens property settings without replacing the All properties context', () => {
    open('/properties/property-a?propertyId=portfolio');
    expect(screen.getByRole('heading', { name: 'North House' })).toBeInTheDocument();
    expect(screen.getByText('Editing property-a')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Properties/ })).toHaveAttribute('href', '/properties?propertyId=portfolio');
  });
  it('does not edit a property outside the accessible catalogue', () => {
    open('/properties/other?propertyId=other');
    expect(screen.getByRole('alert')).toHaveTextContent('Property unavailable');
  });
});
