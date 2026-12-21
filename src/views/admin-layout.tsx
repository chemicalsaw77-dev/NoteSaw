import type { FC, PropsWithChildren } from 'hono/jsx';
import { AvatarCircle, CsrfInput, FlashAlert } from './components';
import { BaseHtml } from './layout';
import type { FlashMessage, UserRow } from '../types';

interface AdminLayoutProps {
  title: string;
  appName: string;
  adminUser: UserRow;
  csrfToken: string;
  activeNav: 'dashboard' | 'users' | 'settings' | 'mfa' | 'logs' | 'events';
  flash: FlashMessage | null;
}

const AdminNavMenu: FC<{ activeNav: AdminLayoutProps['activeNav'] }> = ({ activeNav }) => (
  <div class="d-flex flex-column gap-1">
    <a href="/manage-admin" class={`ns-nav-link ${activeNav === 'dashboard' ? 'active' : ''}`}>
      <i class="bi bi-speedometer2"></i>
      <span>ภาพรวมระบบ</span>
    </a>
    <a href="/manage-admin/users" class={`ns-nav-link ${activeNav === 'users' ? 'active' : ''}`}>
      <i class="bi bi-people-fill"></i>
      <span>จัดการสมาชิก (Account ID)</span>
    </a>
    <a href="/manage-admin/settings" class={`ns-nav-link ${activeNav === 'settings' ? 'active' : ''}`}>
      <i class="bi bi-envelope-at-fill"></i>
      <span>ตั้งค่าอีเมล (App Password)</span>
    </a>
    <a href="/manage-admin/mfa" class={`ns-nav-link ${activeNav === 'mfa' ? 'active' : ''}`}>
      <i class="bi bi-shield-lock-fill"></i>
      <span>โปรไฟล์ & MFA ของฉัน</span>
    </a>
    <a href="/manage-admin/logs" class={`ns-nav-link ${activeNav === 'logs' ? 'active' : ''}`}>
      <i class="bi bi-envelope-paper-fill"></i>
      <span>ประวัติการส่งอีเมล</span>
    </a>
    <a href="/manage-admin/events" class={`ns-nav-link ${activeNav === 'events' ? 'active' : ''}`}>
      <i class="bi bi-activity"></i>
      <span>Log &amp; Event ระบบ</span>
    </a>
    <hr class="border-secondary my-2" />
    <a href="/" target="_blank" rel="noopener noreferrer" class="ns-nav-link">
      <i class="bi bi-box-arrow-up-right"></i>
      <span>เปิดหน้าเว็บผู้ใช้</span>
    </a>
  </div>
);

export const AdminLayout: FC<PropsWithChildren<AdminLayoutProps>> = ({
  title,
  appName,
  adminUser,
  csrfToken,
  activeNav,
  flash,
  children,
}) => (
  <BaseHtml title={`${title} [Admin]`} appName={appName} bodyClass="admin-body">
    <nav class="navbar navbar-dark bg-dark border-bottom border-secondary sticky-top shadow-sm">
      <div class="container-fluid px-3 px-lg-4">
        <div class="d-flex align-items-center gap-2">
          <button
            class="btn btn-outline-light btn-sm d-lg-none"
            type="button"
            data-bs-toggle="offcanvas"
            data-bs-target="#adminMobileSidebar"
            aria-controls="adminMobileSidebar"
            aria-label="เปิดเมนูผู้ดูแลระบบ"
          >
            <i class="bi bi-list fs-5"></i>
          </button>
          <a class="navbar-brand fw-bold d-flex align-items-center gap-2 mb-0" href="/manage-admin">
            <i class="bi bi-shield-lock-fill text-warning"></i>
            <span>{appName} Admin</span>
          </a>
        </div>

        <div class="d-flex align-items-center gap-3">
          <a
            href="/manage-admin/mfa"
            class="text-light small d-none d-sm-inline-flex align-items-center gap-2 text-decoration-none"
          >
            <AvatarCircle
              src={
                adminUser.avatar_r2_key
                  ? `/manage-admin/avatar?v=${encodeURIComponent(adminUser.updated_at)}`
                  : null
              }
              name={adminUser.full_name}
              size={28}
            />
            <span>
              {adminUser.full_name} ({adminUser.account_id})
            </span>
          </a>
          <form method="post" action="/manage-admin/logout" class="mb-0">
            <CsrfInput token={csrfToken} />
            <button type="submit" class="btn btn-outline-danger btn-sm">
              <i class="bi bi-box-arrow-right me-1"></i>ออกจากระบบ
            </button>
          </form>
        </div>
      </div>
    </nav>

    <div
      class="offcanvas offcanvas-start admin-sidebar"
      tabindex={-1}
      id="adminMobileSidebar"
      aria-labelledby="adminMobileSidebarLabel"
    >
      <div class="offcanvas-header border-bottom border-secondary">
        <h5 class="offcanvas-title text-white fw-bold" id="adminMobileSidebarLabel">
          <i class="bi bi-shield-lock-fill text-warning me-2"></i>
          {appName} Admin
        </h5>
        <button type="button" class="btn-close btn-close-white" data-bs-dismiss="offcanvas" aria-label="ปิด"></button>
      </div>
      <div class="offcanvas-body">
        <AdminNavMenu activeNav={activeNav} />
      </div>
    </div>

    <div class="container-fluid px-3 px-lg-4 py-4">
      <div class="d-flex gap-4 align-items-start">
        <aside class="ns-sidebar d-none d-lg-block">
          <div class="card border-0 shadow-sm rounded-3 admin-sidebar">
            <div class="card-body p-3">
              <AdminNavMenu activeNav={activeNav} />
            </div>
          </div>
        </aside>

        <main class="flex-grow-1 min-w-0">
          <FlashAlert flash={flash} />
          {children}
        </main>
      </div>
    </div>
  </BaseHtml>
);
