import type { FC, PropsWithChildren } from 'hono/jsx';
import { AvatarCircle, CsrfInput, FlashAlert } from './components';
import type { CategoryRow, FlashMessage, UserRow } from '../types';

export const BOOTSTRAP_CSS = 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.9/dist/css/bootstrap.min.css';
export const BOOTSTRAP_CSS_SRI = 'sha384-yEPZ7jP9S0QKiUQ0m3jjsO4ProIW7wvR9gXkI7JOGa2XVsw53Yke2bsdkBbjmmiX';
export const BOOTSTRAP_JS = 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.9/dist/js/bootstrap.bundle.min.js';
export const BOOTSTRAP_JS_SRI = 'sha384-WyOxWvTyr1QaMPfiPJSv76iReVthorl5uWlFtZPyK0IEB0hGzo9y5Bp9mYanr8Bu';
export const BOOTSTRAP_ICONS_CSS = 'https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css';

interface BaseHtmlProps {
  title: string;
  appName?: string;
  bodyClass?: string;
}

export const BaseHtml: FC<PropsWithChildren<BaseHtmlProps>> = ({
  title,
  appName = 'NoteSaw',
  bodyClass = '',
  children,
}) => (
  <html lang="th">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <meta name="theme-color" content="#0d6efd" />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-status-bar-style" content="default" />
      <meta name="apple-mobile-web-app-title" content={appName} />
      <link rel="manifest" href="/manifest.json" />
      <link rel="icon" type="image/svg+xml" href="/icon.svg" />
      <link rel="apple-touch-icon" href="/icon.svg" />
      <title>{`${title} — ${appName}`}</title>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
      <link
        href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700&display=swap"
        rel="stylesheet"
      />
      <link
        href={BOOTSTRAP_CSS}
        rel="stylesheet"
        integrity={BOOTSTRAP_CSS_SRI}
        crossorigin="anonymous"
      />
      <link href={BOOTSTRAP_ICONS_CSS} rel="stylesheet" />
      <link href="/styles.css" rel="stylesheet" />
    </head>
    <body class={bodyClass}>
      {children}
      <script
        src={BOOTSTRAP_JS}
        integrity={BOOTSTRAP_JS_SRI}
        crossorigin="anonymous"
      ></script>
      <script src="/app.js?v=20261221"></script>
    </body>
  </html>
);

interface UserLayoutProps {
  title: string;
  appName: string;
  user: UserRow;
  csrfToken: string;
  activeNav: 'dashboard' | 'notes' | 'pinned' | 'reminders' | 'archived' | 'categories' | 'profile';
  categories: CategoryRow[];
  activeCategoryId?: string;
  flash: FlashMessage | null;
}

const SidebarMenu: FC<{
  activeNav: UserLayoutProps['activeNav'];
  categories: CategoryRow[];
  activeCategoryId?: string;
}> = ({ activeNav, categories, activeCategoryId }) => (
  <div class="d-flex flex-column gap-1">
    <a href="/" class={`ns-nav-link ${activeNav === 'dashboard' ? 'active' : ''}`}>
      <i class="bi bi-speedometer2"></i>
      <span>แดชบอร์ดแจ้งเตือน</span>
    </a>
    <a href="/notes" class={`ns-nav-link ${activeNav === 'notes' && !activeCategoryId ? 'active' : ''}`}>
      <i class="bi bi-journal-text"></i>
      <span>โน้ตทั้งหมด</span>
    </a>
    <a href="/notes?view=pinned" class={`ns-nav-link ${activeNav === 'pinned' ? 'active' : ''}`}>
      <i class="bi bi-pin-angle-fill"></i>
      <span>ปักหมุดแล้ว</span>
    </a>
    <a href="/notes?view=reminders" class={`ns-nav-link ${activeNav === 'reminders' ? 'active' : ''}`}>
      <i class="bi bi-bell-fill"></i>
      <span>มีแจ้งเตือน</span>
    </a>
    <a href="/notes?view=archived" class={`ns-nav-link ${activeNav === 'archived' ? 'active' : ''}`}>
      <i class="bi bi-archive-fill"></i>
      <span>คลังเก็บ (Archive)</span>
    </a>

    <hr class="my-2" />
    <div class="d-flex align-items-center justify-content-between px-2 mb-1">
      <small class="text-uppercase text-muted fw-semibold">หมวดหมู่</small>
      <a href="/categories" class="small text-decoration-none">จัดการ</a>
    </div>
    {categories.length === 0 ? (
      <div class="px-2 py-1 small text-muted">ยังไม่มีหมวดหมู่</div>
    ) : (
      categories.map((cat) => (
        <a
          key={cat.id}
          href={`/notes?category=${encodeURIComponent(cat.id)}`}
          class={`ns-nav-link ${activeCategoryId === cat.id ? 'active' : ''}`}
        >
          <span class="ns-color-dot" style={`background-color: ${cat.color};`}></span>
          <span class="text-truncate flex-grow-1">{cat.name}</span>
          {typeof cat.note_count === 'number' && (
            <span class="badge text-bg-light text-dark rounded-pill">{cat.note_count}</span>
          )}
        </a>
      ))
    )}

    <hr class="my-2" />
    <a href="/categories" class={`ns-nav-link ${activeNav === 'categories' ? 'active' : ''}`}>
      <i class="bi bi-tags"></i>
      <span>จัดการหมวดหมู่</span>
    </a>
    <a href="/profile" class={`ns-nav-link ${activeNav === 'profile' ? 'active' : ''}`}>
      <i class="bi bi-person-gear"></i>
      <span>โปรไฟล์ & อีเมลแจ้งเตือน</span>
    </a>
    <div class="px-2 pt-2">
      <small class="text-uppercase text-muted fw-semibold d-block mb-1">สำรองข้อมูลส่วนตัว</small>
      <div class="d-flex gap-2">
        <a href="/export.json" class="btn btn-outline-secondary btn-sm flex-grow-1">
          <i class="bi bi-filetype-json me-1"></i>JSON
        </a>
        <a href="/export.csv" class="btn btn-outline-secondary btn-sm flex-grow-1">
          <i class="bi bi-filetype-csv me-1"></i>CSV
        </a>
      </div>
    </div>
  </div>
);

export const UserLayout: FC<PropsWithChildren<UserLayoutProps>> = ({
  title,
  appName,
  user,
  csrfToken,
  activeNav,
  categories,
  activeCategoryId,
  flash,
  children,
}) => (
  <BaseHtml title={title} appName={appName}>
    <nav class="navbar navbar-expand-lg bg-white border-bottom sticky-top shadow-sm">
      <div class="container-fluid px-3 px-lg-4">
        <div class="d-flex align-items-center gap-2">
          <button
            class="btn btn-outline-secondary d-lg-none"
            type="button"
            data-bs-toggle="offcanvas"
            data-bs-target="#mobileSidebar"
            aria-controls="mobileSidebar"
            aria-label="เปิดเมนู"
          >
            <i class="bi bi-list fs-5"></i>
          </button>
          <a class="navbar-brand fw-bold text-primary d-flex align-items-center gap-2 mb-0" href="/">
            <img src="/icon.svg" alt="" width="30" height="30" class="rounded" />
            <span>{appName}</span>
          </a>
        </div>

        <div class="d-flex align-items-center gap-2">
          <a href="/notes/new" class="btn btn-primary btn-sm px-3 d-flex align-items-center gap-1">
            <i class="bi bi-plus-lg"></i>
            <span class="d-none d-sm-inline">สร้างโน้ตใหม่</span>
            <span class="d-inline d-sm-none">เพิ่มโน้ต</span>
          </a>

          <div class="dropdown">
            <button
              class="btn btn-light border dropdown-toggle d-flex align-items-center gap-2 btn-sm"
              type="button"
              data-bs-toggle="dropdown"
              aria-expanded="false"
            >
              <AvatarCircle
                src={user.avatar_r2_key ? `/avatar?v=${encodeURIComponent(user.updated_at)}` : null}
                name={user.full_name}
                size={26}
              />
              <span class="d-none d-md-inline text-truncate" style="max-width: 140px;">
                {user.full_name}
              </span>
              <span class="badge text-bg-secondary d-none d-sm-inline">{user.account_id}</span>
            </button>
            <ul class="dropdown-menu dropdown-menu-end shadow">
              <li class="px-3 py-2 border-bottom">
                <div class="fw-semibold">{user.full_name}</div>
                <div class="small text-muted">Account ID: {user.account_id}</div>
              </li>
              <li>
                <a class="dropdown-item py-2" href="/profile">
                  <i class="bi bi-person-gear me-2"></i>โปรไฟล์ & เปลี่ยนรหัสผ่าน
                </a>
              </li>
              <li><hr class="dropdown-divider" /></li>
              <li>
                <form method="post" action="/logout" class="px-2">
                  <CsrfInput token={csrfToken} />
                  <button type="submit" class="dropdown-item text-danger rounded py-2">
                    <i class="bi bi-box-arrow-right me-2"></i>ออกจากระบบ
                  </button>
                </form>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </nav>

    {/* Mobile & Tablet Offcanvas Sidebar */}
    <div
      class="offcanvas offcanvas-start"
      tabindex={-1}
      id="mobileSidebar"
      aria-labelledby="mobileSidebarLabel"
    >
      <div class="offcanvas-header border-bottom">
        <h5 class="offcanvas-title fw-bold text-primary d-flex align-items-center gap-2" id="mobileSidebarLabel">
          <img src="/icon.svg" alt="" width="26" height="26" />
          <span>{appName}</span>
        </h5>
        <button type="button" class="btn-close" data-bs-dismiss="offcanvas" aria-label="ปิด"></button>
      </div>
      <div class="offcanvas-body">
        <SidebarMenu
          activeNav={activeNav}
          categories={categories}
          activeCategoryId={activeCategoryId}
        />
      </div>
    </div>

    <div class="container-fluid px-3 px-lg-4 py-4">
      <div class="d-flex gap-4 align-items-start">
        {/* Desktop Sidebar */}
        <aside class="ns-sidebar d-none d-lg-block">
          <div class="card border-0 shadow-sm rounded-3">
            <div class="card-body p-3">
              <SidebarMenu
                activeNav={activeNav}
                categories={categories}
                activeCategoryId={activeCategoryId}
              />
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main class="flex-grow-1 min-w-0">
          <FlashAlert flash={flash} />
          {children}
        </main>
      </div>
    </div>
  </BaseHtml>
);
