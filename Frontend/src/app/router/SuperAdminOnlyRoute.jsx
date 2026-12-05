import { RoleRoute } from "./RoleRoute.jsx";

// Single source of truth for the superadmin guard: RoleRoute already
// sends unauthenticated users to /admin/login and managers to their own
// /manager/dashboard. The previous version here sent everyone —
// including managers and guests — to /admin/dashboard, which then
// bounced managers a second time. Nothing else changes: the backend
// (verifyJWT + requireRole) is still the real authorization boundary.
export const SuperAdminOnlyRoute = ({ children }) => (
  <RoleRoute allowedRoles={["superadmin"]} loginPath="/admin/login">
    {children}
  </RoleRoute>
);
