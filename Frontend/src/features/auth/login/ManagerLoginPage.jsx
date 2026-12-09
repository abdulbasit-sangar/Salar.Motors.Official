import { useTranslation } from "react-i18next";
import LoginPage from "./LoginPage.jsx";

// Route: /manager/login — manager only.
// A superadmin who tries here gets a 403 ROLE_MISMATCH from the backend and
// no session is created.
// A verified manager whose account is still pending signs in to their
// restricted pending account (see LoginPage.jsx); listing tools unlock
// only after a superadmin activates the account.
export default function ManagerLoginPage() {
  const { t } = useTranslation("auth");

  return (
    <LoginPage
      expectedRole="manager"
      dashboardPath="/manager/dashboard"
      heading={{
        title: t("managerLogin.title"),
        subtitle: t("managerLogin.subtitle"),
      }}
    />
  );
}
