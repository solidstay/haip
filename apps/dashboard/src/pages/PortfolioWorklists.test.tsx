import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PortfolioReservations, PortfolioBookingRequests, PortfolioHousekeepingTasks } from './PortfolioWorklists';
import { fetchPortfolioWindow } from '../lib/portfolio-window';

vi.mock('../context/PropertyContext', () => ({ useProperty: () => ({ properties: [
  { id: 'a', name: 'North House', code: 'NORTH' }, { id: 'b', name: 'South House', code: 'SOUTH' },
] }) }));
vi.mock('../lib/portfolio-window', () => ({ fetchPortfolioWindow: vi.fn() }));
function view(page: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={queryClient}>{page}</QueryClientProvider></MemoryRouter>);
}
beforeEach(() => vi.mocked(fetchPortfolioWindow).mockReset());

describe('combined worklists', () => {
  it('shows reservation property and opens the scoped reservation detail', async () => {
    vi.mocked(fetchPortfolioWindow).mockResolvedValue({ rows: [{ id: 'r1', propertyId: 'b', confirmationNumber: 'CONF-1', arrivalDate: '2027-05-10', departureDate: '2027-05-12', status: 'confirmed', totalAmount: '110', currencyCode: 'GBP' }], total: 1 } as never);
    view(<PortfolioReservations />);
    expect(await screen.findByRole('link', { name: 'CONF-1' })).toHaveAttribute('href', '/reservations?propertyId=b&reservationId=r1');
    expect(fetchPortfolioWindow).toHaveBeenCalledWith(['a', 'b'], '/v1/reservations', {}, 1, 20, expect.any(Function));
  });
  it('opens booking requests in the owning property', async () => {
    vi.mocked(fetchPortfolioWindow).mockResolvedValue({ rows: [{ id: 'q1', propertyId: 'a', guestFirstName: 'Ada', guestLastName: 'Guest', guestEmail: 'ada@example.test', arrivalDate: '2027-05-10', departureDate: '2027-05-12', status: 'pending', submittedTotal: '20', currencyCode: 'GBP' }], total: 1 } as never);
    view(<PortfolioBookingRequests />);
    expect(await screen.findByRole('link', { name: 'Ada Guest' })).toHaveAttribute('href', '/booking-requests/q1?propertyId=a');
    expect(screen.getAllByText('North House (NORTH)').length).toBeGreaterThan(1);
  });
  it('opens tasks in the owning property', async () => {
    vi.mocked(fetchPortfolioWindow).mockResolvedValue({ rows: [{ id: 't1', propertyId: 'b', roomNumber: '201', type: 'checkout', status: 'pending', priority: 5, serviceDate: '2027-05-10T00:00:00.000Z' }], total: 1 } as never);
    view(<PortfolioHousekeepingTasks />);
    expect(await screen.findByRole('link', { name: 'South House (SOUTH)' })).toHaveAttribute('href', '/housekeeping?propertyId=b&taskId=t1');
  });
});
