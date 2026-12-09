import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AuthShell, AuthHeading, AuthCardPanel } from "../shared/AuthCard.jsx";
import { Button } from "../../../shared/components/Button.jsx";
import { Spinner } from "../../../shared/components/Spinner.jsx";
import { useAuth } from "../../../store/auth/AuthContext.jsx";
import { useToast } from "../../../store/ui/ToastContext.jsx";

// Route: /manager/pending — the signed-in home of a manager whose
// email is verified but whose account a superadmin has not activated
// yet. The backend session is restricted (listings and dashboard data
// stay blocked server-side), so this page is all a pending manager can
// reach. It re-checks the account status on mount, every 30 seconds,
// and on demand; the moment the account becomes active the manager is
// sent to their dashboard — no re-login needed.
//
// Guests can also land here (e.g. an expired session): they get the
// same explanation with a login button instead of account actions.
export default function ManagerPendingPage() {
  const { t } = useTranslation("auth");
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const { admin, isAuthenticated, isChecking, logout, refreshUser } =
    useAuth();

  const [checkingStatus, setCheckingStatus] = useState(false);
  const activatedToastShown = useRef(false);

  const fallbackEmail =
    location.state?.email ||
    sessionStorage.getItem("managerPendingEmail") ||
    "";
  const email = admin?.email || fallbackEmail;

  // Keep the status fresh while the manager waits on this page.
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    refreshUser();
    const id = setInterval(() => {
      refreshUser();
    }, 30_000);
    return () => clearInterval(id);
  }, [isAuthenticated, refreshUser]);

  // Activation unlocks the account: move straight to the dashboard.
  useEffect(() => {
    if (admin?.accountStatus !== "active") return;
    if (!activatedToastShown.current) {
      activatedToastShown.current = true;
      toast.success(t("pending.activated"));
    }
    navigate("/manager/dashboard", { replace: true });
  }, [admin?.accountStatus, navigate, t, toast]);

  const handleCheckStatus = useCallback(async () => {
    setCheckingStatus(true);
    try {
      const me = await refreshUser();
      if (me && me.accountStatus !== "active") {
        toast.info(t("pending.stillPending"));
      }
    } finally {
      setCheckingStatus(false);
    }
  }, [refreshUser, t, toast]);

  const handleLogout = useCallback(async () => {
    await logout();
    navigate("/manager/login", { replace: true });
  }, [logout, navigate]);

  if (isChecking) {
    return (
      <AuthShell>
        <div className="flex items-center justify-center py-16">
          <Spinner size={32} className="text-brass" />
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthHeading
        eyebrow={t("pending.eyebrow")}
        title={t("pending.title")}
        subtitle={
          email
            ? t("pending.subtitleWithEmail", { email })
            : t("pending.subtitleGeneric")
        }
      />

      <AuthCardPanel>
        {isAuthenticated && email && (
          <p className="text-sm text-ash mb-2">
            {t("pending.signedInAs", { email })}
          </p>
        )}
        <p className="text-sm font-semibold text-bone mb-4">
          {t("pending.statusLabel")}
        </p>

        <div className="space-y-4 text-sm leading-relaxed text-ash">
          <p>
            <span className="font-semibold text-bone">{t("pending.whatNext")}</span>
            <br />
            {t("pending.body1a")}{" "}
            <span className="font-semibold text-bone">{t("pending.activateWord")}</span>{" "}
            {t("pending.body1b")}
          </p>
          <p>{t("pending.body2")}</p>
          <p>{t("pending.body3")}</p>
        </div>

        <div className="mt-6 space-y-3">
          {isAuthenticated ? (
            <>
              <Button
                variant="primary"
                className="w-full"
                loading={checkingStatus}
                onClick={handleCheckStatus}
              >
                {t("pending.checkStatus")}
              </Button>
              <Button
                variant="secondary"
                className="w-full"
                onClick={handleLogout}
              >
                {t("pending.logout")}
              </Button>
            </>
          ) : (
            <Link to="/manager/login">
              <Button variant="primary" className="w-full">
                {t("pending.tryLogin")}
              </Button>
            </Link>
          )}
          <Link to="/">
            <Button variant="secondary" className="w-full">
              {t("pending.backHome")}
            </Button>
          </Link>
        </div>
      </AuthCardPanel>

      {!isAuthenticated && (
        <p className="text-center text-ash text-xs mt-6 leading-relaxed">
          {t("pending.alreadyActivated")}{" "}
          <Link to="/manager/login" className="text-brass-dark font-medium hover:underline">
            {t("pending.goToLogin")}
          </Link>
        </p>
      )}
    </AuthShell>
  );
}
