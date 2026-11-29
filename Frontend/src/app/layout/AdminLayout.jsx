import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth, loginPathForRole } from "../../store/auth/AuthContext.jsx";
import { useToast } from "../../store/ui/ToastContext.jsx";
import { AdminSidebar } from "./AdminSidebar.jsx";
import { SkipToContent } from "../../shared/components/SkipToContent.jsx";
import { OfflineBanner } from "../../shared/components/OfflineBanner.jsx";
import logo from "../../assets/salarmotors.svg";
import { useEscapeKey } from "../../shared/hooks/useEscapeKey.js";
import { MenuIcon, CloseIcon, EyeIcon } from "../../shared/components/icons.jsx";
import { LanguageSwitcher } from "../../shared/components/LanguageSwitcher.jsx";
import { ThemeToggle } from "../../shared/components/ThemeToggle.jsx";
import { areaPath } from "../../shared/utils/areaPath.js";

// The desktop sidebar is fixed (h-dvh, no scroll): it stays put while the
// page content scrolls beside it. The main column is offset by the same
// width (md:ps-64 / lg:ps-[272px]) so nothing slides underneath it.
// The mobile drawer is an overlay, so it keeps its own scroll — that is
// the only scrollable navigation left, and only on small screens.
export const AdminLayout = () => {
  const { t } = useTranslation("layout");
  const { t: tAdmin } = useTranslation("admin");
  const { t: tOptions } = useTranslation("options");
  const { admin, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEscapeKey(() => setDrawerOpen(false), drawerOpen);

  // Page title for the top bar, derived from the current admin route so
  // the header always names the section the admin is looking at.
  const relativePath =
    location.pathname.replace(/^\/(admin|manager)/, "") || "/dashboard";
  let pageTitle = t("admin.panel");
  if (relativePath === "/dashboard") pageTitle = t("admin.dashboard");
  else if (relativePath === "/listings") pageTitle = t("admin.manageListings");
  else if (relativePath === "/listings/create")
    pageTitle = t("admin.createListing");
  else if (/^\/listings\/[^/]+\/edit$/.test(relativePath))
    pageTitle = tAdmin("edit.title");
  else if (relativePath === "/profile") pageTitle = t("admin.profile");
  else if (relativePath === "/managers") pageTitle = t("admin.managers");

  const roleLabel = tOptions(`role.${admin?.role}`, {
    defaultValue: "Admin",
  });

  const handleLogout = async () => {
    // Capture the role BEFORE logout() clears the session: each role
    // returns to its own login page, so a manager is never sent to
    // /admin/login (where their credentials would be rejected).
    const role = admin?.role;
    await logout();
    toast.success(t("admin.loggedOut"));
    navigate(loginPathForRole(role), { replace: true });
  };

  const closeDrawer = () => setDrawerOpen(false);

  const logoutButtonClass =
    "flex w-full min-h-11 items-center gap-3 rounded-xl px-3.5 " +
    "text-sm font-semibold text-ash transition-colors duration-200 " +
    "hover:bg-red-50 hover:text-red-700 focus-visible:outline-none " +
    "focus-visible:ring-2 focus-visible:ring-brass focus-visible:ring-offset-2";

  const userChip = (
    <>
      <div
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E8D9BC] bg-[#F3EBDD] text-sm font-bold text-[#87632C]"
        aria-hidden="true"
      >
        {(admin?.username || admin?.email || "A").trim().charAt(0).toUpperCase()}
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-[#302F2A]">
          {admin?.username || "Admin"}
        </p>
        <p className="mt-0.5 truncate text-xs text-[#858176]">
          {admin?.email}
        </p>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen min-h-dvh bg-[#F7F6F3] text-[#252722]">
      <SkipToContent />

      {/* Desktop sidebar — fixed, full height, never scrolls */}
      <aside
        className="fixed inset-y-0 start-0 z-40 hidden h-dvh w-64 flex-col overflow-hidden border-e border-[#E9E6DF] bg-white md:flex lg:w-[272px]"
        aria-label={t("admin.navigation")}
      >
        <Link
          to="/"
          className="flex h-16 shrink-0 items-center border-b border-[#EEECE6] px-6 transition-colors hover:bg-[#FAF9F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brass"
        >
          <img
            src={logo}
            alt={t("nav.logoAlt")}
            className="h-10 w-auto max-w-full object-contain object-left"
          />
        </Link>

        <div className="min-h-0 flex-1 px-3 py-4">
          <AdminSidebar />
        </div>

        <div className="shrink-0 border-t border-[#E9E6DF] bg-white p-3">
          <div className="mb-2 flex min-w-0 items-center gap-3 rounded-xl bg-[#F8F7F4] p-3">
            {userChip}
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className={logoutButtonClass}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-[18px] w-[18px] shrink-0"
            >
              <path d="M10 17l5-5-5-5" />
              <path d="M15 12H3" />
              <path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" />
            </svg>
            <span>{t("admin.logout")}</span>
          </button>
        </div>
      </aside>

      {/* Mobile navigation drawer */}
      <div
        className={`fixed inset-0 z-[60] md:hidden ${
          drawerOpen
            ? "pointer-events-auto"
            : "pointer-events-none"
        }`}
        aria-hidden={!drawerOpen}
      >
        <button
          type="button"
          tabIndex={drawerOpen ? 0 : -1}
          onClick={closeDrawer}
          className={`absolute inset-0 h-full w-full bg-[#171915]/45 backdrop-blur-[3px] transition-opacity duration-200 ${
            drawerOpen ? "opacity-100" : "opacity-0"
          }`}
          aria-label={t("nav.closeMenu")}
        />

        <aside
          id="admin-mobile-navigation"
          role="dialog"
          aria-modal={drawerOpen ? "true" : undefined}
          aria-label={t("admin.navigation")}
          className={`absolute inset-y-0 start-0 flex w-[min(19rem,88vw)] flex-col border-e border-[#E9E3D7] bg-[#FDFCFA] shadow-[20px_0_60px_rgba(28,27,22,0.13)] transition-transform duration-200 ease-out motion-reduce:transition-none ${
            drawerOpen
              ? "translate-x-0"
              : "ltr:-translate-x-full rtl:translate-x-full"
          }`}
        >
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-[#E9E6DF] px-5">
            <Link
              to="/"
              onClick={closeDrawer}
              tabIndex={drawerOpen ? 0 : -1}
              className="flex min-w-0 items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass"
            >
              <img
                src={logo}
                alt={t("nav.logoAlt")}
                className="h-9 w-auto max-w-[190px] object-contain object-left"
              />
            </Link>

            <button
              type="button"
              onClick={closeDrawer}
              tabIndex={drawerOpen ? 0 : -1}
              aria-label={t("nav.closeMenu")}
              className="ms-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#EAE7E0] bg-white text-[#625F56] transition-colors hover:bg-[#F3F0E9] hover:text-[#252722] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass"
            >
              <CloseIcon className="h-[18px] w-[18px]" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain px-2 py-5">
            <AdminSidebar onNavigate={closeDrawer} />
          </div>

          <div className="shrink-0 border-t border-[#E9E6DF] bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="mb-2 flex min-w-0 items-center gap-3 rounded-xl bg-[#F8F7F4] p-3">
              {userChip}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className={logoutButtonClass}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-[18px] w-[18px] shrink-0"
              >
                <path d="M10 17l5-5-5-5" />
                <path d="M15 12H3" />
                <path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" />
              </svg>
              <span>{t("admin.logout")}</span>
            </button>
          </div>
        </aside>
      </div>

      {/* Main content column — offset by the fixed sidebar width */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col md:ps-64 lg:ps-[272px]">
        {/* Admin top bar — one clean row: section title, role, actions */}
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#E9E6DF] bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={t("nav.openMenu")}
              aria-controls="admin-mobile-navigation"
              aria-expanded={drawerOpen}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#EAE7E0] bg-white text-[#45443D] transition-colors hover:bg-[#F5F3EE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass md:hidden"
            >
              <MenuIcon className="h-5 w-5" />
            </button>

            <h1 className="truncate text-base font-semibold text-[#252722] sm:text-lg">
              {pageTitle}
            </h1>

            <span className="hidden shrink-0 rounded-full border border-[#E8D9BC] bg-[#F7F0E4] px-2.5 py-1 text-[11px] font-semibold text-[#80551F] sm:inline-flex">
              {roleLabel}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              to="/"
              className="hidden h-10 items-center gap-2 rounded-lg border border-[#EAE7E0] bg-white px-3 text-sm font-medium text-[#45443D] transition-colors hover:bg-[#F5F3EE] hover:text-[#252722] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass md:inline-flex"
            >
              <EyeIcon className="h-4 w-4 text-current" aria-hidden="true" />
              {t("admin.viewSite")}
            </Link>

            <span
              aria-hidden="true"
              className="mx-1 hidden h-6 w-px bg-[#E9E6DF] md:block"
            />

            <ThemeToggle />
            <LanguageSwitcher tone="light" />

            <span
              aria-hidden="true"
              className="mx-1 hidden h-6 w-px bg-[#E9E6DF] sm:block"
            />

            <Link
              to={areaPath(admin?.role, "/profile")}
              className="flex min-w-0 items-center gap-2.5 rounded-lg p-1 pe-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass"
              aria-label={admin?.username || "Admin"}
            >
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E8D9BC] bg-[#F3EBDD] text-sm font-bold text-[#87632C]"
                aria-hidden="true"
              >
                {(admin?.username || admin?.email || "A")
                  .trim()
                  .charAt(0)
                  .toUpperCase()}
              </span>
              <span className="hidden max-w-36 truncate text-sm font-semibold text-[#302F2A] lg:block">
                {admin?.username || "Admin"}
              </span>
            </Link>
          </div>
        </header>

        <main
          id="main-content"
          className="min-w-0 flex-1 overflow-x-hidden"
        >
          <OfflineBanner />
          <Outlet />
        </main>
      </div>
    </div>
  );
};
