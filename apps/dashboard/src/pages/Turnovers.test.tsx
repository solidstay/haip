import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import Turnovers from './Turnovers';
import { api } from '../lib/api';

vi.mock('../context/PropertyContext', () => ({ useProperty: () => ({
  propertyId: 'portfolio', isPortfolioMode: true,
  properties: [{ id: 'a', name: 'North Apartment' }, { id: 'b', name: 'South Apartment' }],
}) }));
vi.mock('../lib/api', () => ({ api: { get: vi.fn() } }));

it('shows both properties by default and opens each task within its owning property', async () => {
  vi.mocked(api.get).mockImplementation(async (url, config) => {
    if (url.endsWith('cleaners')) return { data: [] };
    const id = config?.params.propertyId;
    return { data: { start: '2026-12-08', today: '2026-12-08', tasks: [{
      id: 'task-' + id, roomNumber: 'Unit ' + id, date: '2026-12-08', scheduledDeparture: '2026-12-08',
      status: id === 'a' ? 'inspected' : 'completed', autoInspected: id === 'a',
    }] } };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={client}><Turnovers /></QueryClientProvider></MemoryRouter>);
  expect(await screen.findByRole('heading', { name: 'Unit a' })).toBeVisible();
  expect(await screen.findByRole('heading', { name: 'Unit b' })).toBeVisible();
  expect(screen.getByText('Automatically passed')).toBeVisible();
  expect(screen.getByText('Awaiting inspection')).toBeVisible();
  expect(screen.getAllByRole('link', { name: 'Open task' }).map(link => link.getAttribute('href'))).toEqual([
    '/housekeeping?propertyId=a&taskId=task-a', '/housekeeping?propertyId=b&taskId=task-b',
  ]);
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'b' } });
  expect(await screen.findByRole('heading', { name: 'Unit b' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Unit a' })).toBeNull();
});
