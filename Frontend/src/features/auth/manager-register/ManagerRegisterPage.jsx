import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { isolateLtr } from "../../../shared/utils/format.js";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useToast } from "../../../store/ui/ToastContext.jsx";
import { useAuth } from "../../../store/auth/AuthContext.jsx";
import { Input } from "../../../shared/components/Input.jsx";
import { Button } from "../../../shared/components/Button.jsx";
import { EyeIcon, EyeOffIcon } from "../../../shared/components/icons.jsx";
import {
  AuthShell,
  AuthHeading,
  AuthCardPanel,
  AuthFormError,
  AuthFootnote,
} from "../shared/AuthCard.jsx";
import {
  validateManagerRegisterForm,
  validateOtpForm,
  validateForgotPasswordForm,
  hasErrors,
} from "../../../shared/utils/validators.js";
import { parseApiError } from "../../../services/api/client.js";
import {
  registerManager as apiRegisterManager,
  verifyManagerEmail as apiVerifyManagerEmail,
  resendManagerVerificationOtp as apiResendManagerVerificationOtp,
} from "../../../services/auth/authApi.js";

const OTP_SECONDS = 600; // 10 minutes — matches the backend OTP lifetime.
const RESEND_COOLDOWN_SECONDS = 60;

// Manager/Sub-Admin RBAC — self-registration is a two-step flow: submit
// account details, then confirm ownership of the email via OTP before the
// account can log in. This mirrors ForgotPasswordPage.jsx's step pattern
// and OTP UI so it feels like a natural extension of the existing app.
export default function ManagerRegisterPage() {
  const { t } = useTranslation("auth");
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const { completeManagerVerification } = useAuth();

  // Arriving from the login page with an unverified account: open the
  // verify step directly, with Resend available immediately.
  const verifyEmailFromLogin =
    typeof location.state?.verifyEmail === "string"
      ? location.state.verifyEmail
      : "";

  // step: "register" -> "verify" (then /manager/pending after the code checks out)
  const [step, setStep] = useState(verifyEmailFromLogin ? "verify" : "register");
  const [form, setForm] = useState({
    username: "",
    email: verifyEmailFromLogin,
    password: "",
    confirmPassword: "",
  });
  const [otp, setOtp] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  // Shown when the manager already has an account (e.g. they closed the
  // tab after registering) and needs a fresh code without re-registering.
  const [showResend, setShowResend] = useState(false);
  const [resendEmail, setResendEmail] = useState("");

  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const [secondsLeft, setSecondsLeft] = useState(OTP_SECONDS);
  const [resendCooldown, setResendCooldown] = useState(0);
  const timerRef = useRef(null);

  useEffect(() => {
    if (step !== "verify") return undefined;
    setSecondsLeft(OTP_SECONDS);
    timerRef.current = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [step]);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const id = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [resendCooldown]);

  const formatTime = (totalSeconds) => {
    const m = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
    const s = String(totalSeconds % 60).padStart(2, "0");
    return `${m}:${s}`;
  };

  const updateField = (key) => (e) => {
    setForm((prev) => ({ ...prev, [key]: e.target.value }));
    setFieldErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  // ── Step 1: register ──────────────────────────────────────────────────────
  const handleRegister = async (e) => {
    e.preventDefault();
    const errors = validateManagerRegisterForm(form);
    setFieldErrors(errors);
    setFormError(null);
    if (hasErrors(errors)) return;

    setSubmitting(true);
    try {
      const result = await apiRegisterManager(form);
      // The account exists even when the email could not be sent
      // (emailSent === false): still move to the verify step, where
      // Resend OTP is available, instead of stranding the manager here.
      // resumed means an earlier unverified registration was continued
      // with a fresh code rather than creating a duplicate account.
      if (result?.resumed) {
        toast.info(t("manager.resumed"));
      } else if (result?.emailSent === false) {
        toast.info(t("manager.emailNotSent"));
      } else {
        toast.success(t("manager.created"));
      }
      setStep("verify");
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.status === 409) {
        // The email already belongs to a verified account (or the main
        // admin). Point at the two ways forward — sign in, or get a
        // fresh code if verification was never finished — instead of
        // leaving a bare error on the form.
        setShowResend(true);
        setResendEmail(form.email.trim().toLowerCase());
      }
      setFormError(parsed.errors.length ? parsed.errors : [parsed.message]);
    } finally {
      setSubmitting(false);
    }
  };

  // ── Step 2: verify email OTP ──────────────────────────────────────────────
  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    const errors = validateOtpForm({ otp });
    setFieldErrors(errors);
    setFormError(null);
    if (hasErrors(errors)) return;

    setSubmitting(true);
    try {
      const result = await apiVerifyManagerEmail({ email: form.email.trim().toLowerCase(), otp: otp.trim() });
      toast.success(t("manager.verified"));
      // Verification signs the manager into their pending account: the
      // backend issued a restricted session with this response. Sync
      // it into auth state, then show the pending account home. The
      // email is also kept in sessionStorage so the page can still
      // greet a guest (e.g. after the session expires).
      if (result?.admin) {
        completeManagerVerification(result.admin);
      }
      sessionStorage.setItem("managerPendingEmail", form.email.trim().toLowerCase());
      navigate("/manager/pending", {
        replace: true,
        state: { email: form.email.trim().toLowerCase() },
      });
    } catch (err) {
      const parsed = parseApiError(err);
      if (parsed.code === "EMAIL_ALREADY_VERIFIED") {
        toast.info(parsed.message);
        navigate("/manager/login", { replace: true });
        return;
      }
      setFormError(parsed.errors.length ? parsed.errors : [parsed.message]);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0) return;
    setFormError(null);
    setSubmitting(true);
    try {
      await apiResendManagerVerificationOtp({ email: form.email.trim().toLowerCase() });
      toast.success(t("manager.resent"));
      setOtp("");
      setSecondsLeft(OTP_SECONDS);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (err) {
      const parsed = parseApiError(err);
      setFormError(parsed.errors.length ? parsed.errors : [parsed.message]);
    } finally {
      setSubmitting(false);
    }
  };

  // Already registered but never got (or lost) the code — e.g. the tab
  // was closed after registering, or the email failed to send. The
  // resend endpoint answers generically for any email, so this reveals
  // nothing about which accounts exist; a real pending account gets a
  // fresh code and moves straight to the verify step.
  const handleResendEntry = async (e) => {
    e.preventDefault();
    const errors = validateForgotPasswordForm({ email: resendEmail });
    setFieldErrors(errors);
    setFormError(null);
    if (hasErrors(errors)) return;

    setSubmitting(true);
    try {
      const email = resendEmail.trim().toLowerCase();
      await apiResendManagerVerificationOtp({ email });
      setForm((prev) => ({ ...prev, email }));
      toast.success(t("manager.resent"));
      setStep("verify");
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setShowResend(false);
    } catch (err) {
      const parsed = parseApiError(err);
      setFormError(parsed.errors.length ? parsed.errors : [parsed.message]);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell>
      {step === "register" && (
        <>
          <AuthHeading
            eyebrow={t("manager.eyebrow")}
            title={t("manager.title")}
            subtitle={t("manager.subtitle")}
          />
          <AuthCardPanel>
            <form onSubmit={handleRegister} className="space-y-4" noValidate>
              <AuthFormError messages={formError} />
              <Input
                label={t("common.username")}
                autoComplete="username"
                required
                value={form.username}
                onChange={updateField("username")}
                error={fieldErrors.username}
              />
              <Input
                label={t("common.email")}
                type="email"
                autoComplete="email"
                required
                value={form.email}
                onChange={updateField("email")}
                error={fieldErrors.email}
              />
              <div className="relative">
                <Input
                  label={t("common.password")}
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  hint={
                    !fieldErrors.password
                      ? t("manager.passwordHint", { min: 8 })
                      : undefined
                  }
                  required
                  value={form.password}
                  onChange={updateField("password")}
                  error={fieldErrors.password}
                  className="pe-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute end-3.5 top-[22px] h-11 flex items-center justify-center text-ash hover:text-bone transition-colors focus:outline-none"
                  aria-label={showPassword ? t("common.hidePassword") : t("common.showPassword")}
                >
                  {showPassword ? <EyeOffIcon className="h-[18px] w-[18px]" /> : <EyeIcon className="h-[18px] w-[18px]" />}
                </button>
              </div>
              <div className="relative">
                <Input
                  label={t("common.confirmPassword")}
                  type={showConfirmPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  value={form.confirmPassword}
                  onChange={updateField("confirmPassword")}
                  error={fieldErrors.confirmPassword}
                  className="pe-12"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  className="absolute end-3.5 top-[22px] h-11 flex items-center justify-center text-ash hover:text-bone transition-colors focus:outline-none"
                  aria-label={showConfirmPassword ? t("common.hidePassword") : t("common.showPassword")}
                >
                  {showConfirmPassword ? <EyeOffIcon className="h-[18px] w-[18px]" /> : <EyeIcon className="h-[18px] w-[18px]" />}
                </button>
              </div>

              <Button type="submit" variant="primary" className="w-full" loading={submitting}>
                {t("manager.submit")}
              </Button>
            </form>
          </AuthCardPanel>
          {showResend && (
            <AuthCardPanel>
              <form onSubmit={handleResendEntry} className="space-y-4" noValidate>
                <p className="text-sm text-ash leading-relaxed">
                  {t("manager.resendHint")}
                </p>
                <AuthFormError messages={formError} />
                <Input
                  label={t("common.email")}
                  type="email"
                  autoComplete="email"
                  required
                  value={resendEmail}
                  onChange={(e) => {
                    setResendEmail(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, email: undefined }));
                  }}
                  error={fieldErrors.email}
                />
                <Button type="submit" variant="primary" className="w-full" loading={submitting}>
                  {t("manager.resend")}
                </Button>
              </form>
            </AuthCardPanel>
          )}
          <AuthFootnote>
            {t("manager.alreadyVerified")}{" "}
            <Link to="/manager/login" className="text-brass-dark font-medium hover:underline">
              {t("manager.signIn")}
            </Link>
            <br />
            <button
              type="button"
              onClick={() => setShowResend((prev) => !prev)}
              className="text-brass-dark font-medium hover:underline"
            >
              {t("manager.alreadyRegistered")}
            </button>
          </AuthFootnote>
        </>
      )}

      {step === "verify" && (
        <>
          <AuthHeading
            eyebrow={t("manager.eyebrow")}
            title={t("manager.verifyTitle")}
            subtitle={t("manager.verifySubtitle", {
              email: isolateLtr(form.email),
            })}
          />
          <AuthCardPanel>
            <form onSubmit={handleVerifyOtp} className="space-y-4" noValidate>
              <AuthFormError messages={formError} />
              <Input
                label={t("common.verificationCode")}
                dir="ltr"
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                required
                value={otp}
                onChange={(e) => {
                  setOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                  setFieldErrors((prev) => ({ ...prev, otp: undefined }));
                }}
                error={fieldErrors.otp}
                className="text-center tracking-[0.5em] text-lg font-mono"
              />
              <p className="text-xs text-ash text-center">
                {t("manager.expiresIn")}{" "}
                <span
                  className={
                    secondsLeft === 0
                      ? "ltr-isolate text-danger font-mono"
                      : "ltr-isolate text-bone font-mono"
                  }
                >
                  {formatTime(secondsLeft)}
                </span>
              </p>

              <Button type="submit" variant="primary" className="w-full" loading={submitting}>
                {t("common.verifyEmail")}
              </Button>

              <p className="text-center text-ash text-xs">
                {t("manager.noCode")}{" "}
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={resendCooldown > 0 || submitting}
                  className="text-brass-dark font-medium hover:underline disabled:text-ash disabled:no-underline disabled:cursor-not-allowed"
                >
                  {resendCooldown > 0
                    ? t("manager.resendIn", { seconds: resendCooldown })
                    : t("manager.resend")}
                </button>
              </p>
            </form>
          </AuthCardPanel>
        </>
      )}

    </AuthShell>
  );
}
