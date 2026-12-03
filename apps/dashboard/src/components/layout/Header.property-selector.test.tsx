import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/helpers';
import Header from './Header';

const property = vi.hoisted(() => ({ id: 'property-a', set: vi.fn() }));
vi.mock('../../context/PropertyContext', () => ({ useProperty: () => ({
  propertyId: property.id,
  properties: [
    { id: 'property-a', name: 'First property', code: 'FIRST' },
    { id: 'property-b', name: 'Second property', code: 'SECOND' },
  ],
  isPortfolioMode: false,
  setPropertyId: property.set,
}) }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ hasRole: () => false, user: null, roles: [], authEnabled: true, logout: () => {} }) }));
vi.mock('../../hooks/useSocket', () => ({ useSocket: () => ({ connected: true }) }));
vi.mock('../search/CommandPalette', () => ({ default: () => null, useCommandPaletteShortcut: () => {} }));
vi.mock('../notifications/NotificationBell', () => ({ default: () => null }));
vi.mock('../help/HelpPanel', () => ({ default: () => null }));

beforeEach(() => { property.id = 'property-a'; property.set.mockClear(); });

describe('property selector', () => {
  it('closes on an outside click without changing the current property', async () => {
    renderWithProviders(<Header onMenuClick={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: /First property/ }));
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await userEvent.click(document.body);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /First property/ })).toHaveAttribute('aria-expanded', 'false');
    expect(property.set).not.toHaveBeenCalled();
  });

  it('closes when focus moves away and on Escape, and still accepts a choice', async () => {
    const view = renderWithProviders(<Header onMenuClick={() => {}} />);
    const trigger = screen.getByRole('button', { name: /First property/ });
    await userEvent.click(trigger);
    fireEvent.focusIn(screen.getByRole('button', { name: 'Help' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await userEvent.click(trigger);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('option', { name: /Second property/ }));
    expect(property.set).toHaveBeenCalledWith('property-b');
    property.id = 'property-b';
    view.rerender(<Header onMenuClick={() => {}} />);
    expect(screen.getByRole('button', { name: /Second property/ })).toHaveAttribute('aria-expanded', 'false');
  });
});
