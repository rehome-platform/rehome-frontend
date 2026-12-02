import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ModeratorLayout from '../../../src/layouts/ModeratorLayout.jsx';
import AdminSidebar from '../../../src/features/admin/components/AdminSidebar.jsx';
import ProfilePage from '../../../src/features/auth/pages/ProfilePage.jsx';

const mockLogout = vi.fn();
let mockAuthState = {
  user: {
    fullName: 'Phạm Thị Thu Hà',
    email: 'moderator1@rehome.com',
    memberCode: 'MOD000001',
    role: 'moderator',
    warehouseName: 'Kho ReHome TP.HCM',
  },
  isAuthenticated: true,
  logout: mockLogout,
  loggingOut: false,
  updateProfile: vi.fn(),
  changePassword: vi.fn(),
};

vi.mock('../../../src/context/AuthContext.jsx', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('../../../src/components/notification/index.js', () => ({
  NotificationBell: () => <div data-testid="notification-bell" />,
}));

vi.mock('../../../src/features/auth/services/auth.service.js', () => ({
  default: {
    getCurrentUser: vi.fn(() => Promise.resolve(null)),
  },
}));

describe('P0.1b: Sidebar & Profile Logout Separation + Confirmation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockLogout.mockResolvedValue(undefined);
    mockAuthState = {
      user: {
        fullName: 'Phạm Thị Thu Hà',
        email: 'moderator1@rehome.com',
        memberCode: 'MOD000001',
        role: 'moderator',
        warehouseName: 'Kho ReHome TP.HCM',
      },
      isAuthenticated: true,
      logout: mockLogout,
      loggingOut: false,
      updateProfile: vi.fn(),
      changePassword: vi.fn(),
    };
  });

  describe('ModeratorLayout sidebar footer', () => {
    it('separates Cài đặt and Đăng xuất into distinct 36px+ interactive targets without dot separator', () => {
      render(
        <MemoryRouter initialEntries={['/moderator']}>
          <ModeratorLayout>
            <div>Body</div>
          </ModeratorLayout>
        </MemoryRouter>
      );

      const settingsLink = screen.getByRole('link', { name: 'Cài đặt' });
      const logoutBtn = screen.getByRole('button', { name: 'Đăng xuất' });

      expect(settingsLink.className).toContain('min-h-[36px]');
      expect(settingsLink.className).toContain('rounded-lg');
      expect(settingsLink.className).toContain('text-xs');
      expect(settingsLink.querySelector('[data-sidebar-label]')).not.toBeNull();

      expect(logoutBtn.className).toContain('min-h-[36px]');
      expect(logoutBtn.className).toContain('rounded-lg');
      expect(logoutBtn.className).toContain('text-xs');
      expect(logoutBtn.querySelector('[data-sidebar-label]')).not.toBeNull();

      const footer = settingsLink.parentElement;
      expect(footer.className).toContain('justify-between');
      expect(footer.className).toContain('gap-2');
      expect(footer.textContent).not.toContain('·');
    });

    it('does not call logout immediately; opens ConfirmDialog, cancels on Hủy, and calls logout once on confirm', async () => {
      render(
        <MemoryRouter initialEntries={['/moderator']}>
          <ModeratorLayout>
            <div>Body</div>
          </ModeratorLayout>
        </MemoryRouter>
      );

      fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));

      expect(mockLogout).not.toHaveBeenCalled();
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText('Xác nhận đăng xuất')).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(mockLogout).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
      const reopenedDialog = screen.getByRole('dialog');
      fireEvent.click(within(reopenedDialog).getByRole('button', { name: 'Đăng xuất' }));

      await waitFor(() => {
        expect(mockLogout).toHaveBeenCalledTimes(1);
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
    });
  });

  describe('AdminSidebar footer', () => {
    it('gives Cài đặt and Đăng xuất min-h-[36px] targets and renders collapsed divider before Logout', () => {
      mockAuthState.user = { fullName: 'Quản trị viên', email: 'admin@rehome.vn', role: 'admin' };

      const { rerender } = render(
        <MemoryRouter initialEntries={['/admin']}>
          <AdminSidebar isCollapsed={false} onToggleCollapse={vi.fn()} />
        </MemoryRouter>
      );

      const settingsLink = screen.getByRole('link', { name: 'Cài đặt' });
      const logoutBtn = screen.getByRole('button', { name: 'Đăng xuất' });

      expect(settingsLink.className).toContain('min-h-[36px]');
      expect(settingsLink.className).toContain('rounded-lg');
      expect(settingsLink.className).toContain('text-xs');
      expect(logoutBtn.className).toContain('min-h-[36px]');
      expect(logoutBtn.className).toContain('rounded-lg');
      expect(logoutBtn.className).toContain('text-xs');

      const footerExpanded = settingsLink.parentElement;
      expect(footerExpanded.className).toContain('justify-between');
      expect(footerExpanded.className).toContain('gap-2');
      expect(footerExpanded.querySelector('[data-testid="sidebar-footer-divider"]')).toBeNull();

      rerender(
        <MemoryRouter initialEntries={['/admin']}>
          <AdminSidebar isCollapsed={true} onToggleCollapse={vi.fn()} />
        </MemoryRouter>
      );

      const footerCollapsed = screen.getByRole('link', { name: 'Cài đặt' }).parentElement;
      expect(footerCollapsed.className).toContain('flex-col');
      expect(footerCollapsed.className).toContain('gap-3');
      expect(footerCollapsed.querySelector('[data-testid="sidebar-footer-divider"]')).not.toBeNull();
    });

    it('opens Xác nhận đăng xuất on Đăng xuất click and only calls logout after confirming', async () => {
      mockAuthState.user = { fullName: 'Quản trị viên', email: 'admin@rehome.vn', role: 'admin' };

      render(
        <MemoryRouter initialEntries={['/admin']}>
          <AdminSidebar isCollapsed={false} onToggleCollapse={vi.fn()} />
        </MemoryRouter>
      );

      fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
      expect(mockLogout).not.toHaveBeenCalled();

      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText('Xác nhận đăng xuất')).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(mockLogout).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất' }));
      const reopened = screen.getByRole('dialog');
      fireEvent.click(within(reopened).getByRole('button', { name: 'Đăng xuất' }));

      await waitFor(() => {
        expect(mockLogout).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('ProfilePage logout buttons', () => {
    it('requires confirmation on header "Đăng xuất phiên" button before calling logout()', async () => {
      render(
        <MemoryRouter initialEntries={['/profile']}>
          <ProfilePage />
        </MemoryRouter>
      );

      fireEvent.click(screen.getByRole('button', { name: /Đăng xuất phiên/i }));
      expect(mockLogout).not.toHaveBeenCalled();

      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText('Xác nhận đăng xuất')).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
      expect(mockLogout).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Đăng xuất phiên/i }));
      const reopened = screen.getByRole('dialog');
      fireEvent.click(within(reopened).getByRole('button', { name: 'Đăng xuất' }));

      await waitFor(() => {
        expect(mockLogout).toHaveBeenCalledTimes(1);
      });
    });

    it('requires confirmation on sessions tab "Đăng xuất phiên này" button before calling logout()', async () => {
      render(
        <MemoryRouter initialEntries={['/profile']}>
          <ProfilePage />
        </MemoryRouter>
      );

      fireEvent.click(screen.getByRole('button', { name: /Phiên làm việc/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Đăng xuất phiên này' }));
      expect(mockLogout).not.toHaveBeenCalled();

      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText('Xác nhận đăng xuất')).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Đăng xuất' }));
      await waitFor(() => {
        expect(mockLogout).toHaveBeenCalledTimes(1);
      });
    });
  });
});
