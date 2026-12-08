import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import AdminLayout from './AdminLayout';
vi.mock('./AppLayout', () => ({default: ({children}: {children: React.ReactNode}) => <main>{children}</main>}));
const auth = vi.hoisted(() => ({ admin: false, editor: false }));
vi.mock('../../lib/website', () => ({ websiteApiUrl: () => auth.editor ? 'https://content.example.test' : undefined }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ hasRole: () => auth.admin }) }));
function setup(child: React.ReactNode, path = '/admin/features') {
  render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/admin/*" element={<AdminLayout>{child}</AdminLayout>} />
    <Route path="/properties" element={<h1>Staff workspace</h1>} />
  </Routes></MemoryRouter>);
}
describe('Settings administration pages', () => {
  it('shows the optional website page workspace only when configured', () => {
    auth.admin = true; auth.editor = true; setup(<h1>Admin features</h1>);
    expect(screen.getByRole('link', { name: 'Website pages' })).toHaveAttribute('href', '/admin/website/pages?propertyId=portfolio');
    auth.editor = false;
  });
  it('redirects staff without mounting configuration controls', () => {
    auth.admin = false;
    const mount = vi.fn();
    function Controls() { mount(); return <button>Save menu</button>; }
    setup(<Controls />);
    expect(screen.getByRole('heading', { name: 'Staff workspace' })).toBeInTheDocument();
    expect(screen.queryByText('Administration')).not.toBeInTheDocument();
    expect(mount).not.toHaveBeenCalled();
  });
  it('leads from Staff access to local account controls without repeating the administration menu', () => {
    auth.admin = true; setup(<h1>Staff access</h1>, '/admin/staff');
    expect(screen.getByRole('link', { name: 'Property accounts' })).toHaveAttribute('href', '/settings/users?propertyId=portfolio');
    expect(screen.queryByRole('link', { name: 'Admin features' })).not.toBeInTheDocument();
  });
});
