import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/helpers';
import PortfolioGuestList from './PortfolioGuestList';

const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../lib/api', () => ({ api: { get: mocks.get } }));
vi.mock('../../context/PropertyContext', () => ({ useProperty: () => ({
  propertiesLoading: false,
  properties: [{ id: 'property-a', name: 'North House' }, { id: 'property-b', name: 'South House' }],
}) }));

beforeEach(() => {
  mocks.get.mockReset();
  mocks.get.mockImplementation((_path: string, { params }: { params: { propertyId: string; page: number } }) => {
    const shared = { id: 'guest-a', firstName: 'Alex', lastName: 'Guest', email: 'alex@example.test' };
    const data = params.propertyId === 'property-a'
      ? params.page === 1 ? [shared] : [{ id: 'guest-c', firstName: 'Charlie', lastName: 'Guest' }]
      : params.page === 1 ? [shared, { id: 'guest-b', firstName: 'Blair', lastName: 'Guest' }] : [];
    return Promise.resolve({ data: { data, total: params.propertyId === 'property-a' ? 101 : 2 } });
  });
});

describe('portfolio guest directory', () => {
  it('combines property-scoped results, labels each property, and loads later pages', async () => {
    renderWithProviders(<PortfolioGuestList />);
    await waitFor(() => expect(screen.getByText('2 guests loaded across 2 properties')).toBeInTheDocument());
    expect(screen.getAllByRole('link', { name: 'Alex Guest' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'North House' })).toHaveAttribute('href', '/guests/guest-a?propertyId=portfolio&guestPropertyId=property-a');
    expect(screen.getAllByRole('link', { name: 'South House' })[0]).toHaveAttribute('href', '/guests/guest-a?propertyId=portfolio&guestPropertyId=property-b');
    await userEvent.click(screen.getByRole('button', { name: 'Load more guests' }));
    await waitFor(() => expect(screen.getByText('3 guests across 2 properties')).toBeInTheDocument());
    expect(mocks.get).toHaveBeenCalledWith('/v1/guests', expect.objectContaining({ params: expect.objectContaining({ propertyId: 'property-a', page: 2, limit: 100 }) }));
  });
});
