import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import Cleaning from './Cleaning';
import { api } from '../lib/api';

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { name: 'Alex Taylor' }, logout: vi.fn() }) }));
vi.mock('../lib/api', () => ({ api: { get: vi.fn() } }));

it('greets the worker and keeps completed checklists collapsed while active checklists can also be toggled', async () => {
  const values = {
    propertyId: 'p', propertyName: 'Demo apartment', date: '2026-12-08', today: '2026-12-08',
    type: 'checkout', checklist: [{ item: 'Check the bathroom', checked: true }],
  };
  vi.mocked(api.get).mockResolvedValue({ data: {
    properties: [{ id: 'p', name: 'Demo apartment' }], found: [], tasks: [
      { ...values, id: 'a', unit: 'Unit A', status: 'completed' },
      { ...values, id: 'b', unit: 'Unit B', status: 'in_progress' },
    ],
  } });
  render(<QueryClientProvider client={new QueryClient()}><Cleaning /></QueryClientProvider>);

  expect(screen.getByText('Hello, Alex')).toBeVisible();
  await screen.findByRole('heading', { name: 'Unit A' });
  const [finished, active] = screen.getAllByText('Checklist · 1/1');
  expect(finished.closest('details')).not.toHaveAttribute('open');
  expect(active.closest('details')).toHaveAttribute('open');
  fireEvent.click(finished);
  fireEvent.click(active);
  expect(finished.closest('details')).toHaveAttribute('open');
  expect(active.closest('details')).not.toHaveAttribute('open');
});
