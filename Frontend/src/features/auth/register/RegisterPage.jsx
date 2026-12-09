import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../../store/auth/AuthContext.jsx";
import { useToast } from "../../../store/ui/ToastContext.jsx";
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
import { validateRegisterForm, hasErrors } from "../../../shared/utils/validators.js";
import { parseApiError } from "../../../services/api/client.js";

export default function RegisterPage() {
  const { t } = useTranslation("auth");
  const { register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    username: "",
    email: "",
    password: "",
    setupToken: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showSetupToken, setShowSetupToken] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [alreadySetUp, setAlreadySetUp] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const updateField = (key) => (e) => {
    setForm((prev) => ({ ...prev, [key]: e.target.value }));
    setFieldErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errors = validateRegisterForm(form);
    setFieldErrors(errors);
    setFormError(null);
    setAlreadySetUp(false);
    if (hasErrors(errors)) return;

    setSubmitting(true);
    try {
      await register(form);
      toast.success(t("register.success"));
      navigate("/admin/dashboard", { replace: true });
    } catch (err) {
      const parsed = parseApiError(err);
      // Route on the backend's machine-readable code: a wrong setup
      // token belongs on its own field, an existing superadmin points
      // to Login, and a disabled setup explains itself as a form error.
      if (parsed.code === "SETUP_TOKEN_INVALID") {
        setFieldErrors((prev) => ({ ...prev, setupToken: parsed.message }));
        return;
      }
      if (parsed.code === "ADMIN_ALREADY_EXISTS") {
        setAlreadySetUp(true);
      }
      setFormError(parsed.errors.length ? parsed.errors : [parsed.message]);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell>
      <AuthHeading
        eyebrow={t("register.eyebrow")}
        title={t("register.title")}
        subtitle={t("register.subtitle")}
      />

      <AuthCardPanel>
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <AuthFormError messages={formError}>
            {alreadySetUp && (
              <p className="text-danger text-sm mt-1">
                <Link to="/admin/login" className="underline font-medium">
                  {t("register.goToLogin")}{" "}
                  <span aria-hidden="true" className="inline-block rtl:-scale-x-100">
                    →
                  </span>
                </Link>
              </p>
            )}
          </AuthFormError>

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
                !fieldErrors.password ? t("register.passwordHint", { min: 8 }) : undefined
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
              label={t("register.setupToken")}
              type={showSetupToken ? "text" : "password"}
              autoComplete="off"
              hint={
                !fieldErrors.setupToken ? t("register.setupTokenHint") : undefined
              }
              required
              value={form.setupToken}
              onChange={updateField("setupToken")}
              error={fieldErrors.setupToken}
              className="pe-12"
            />
            <button
              type="button"
              onClick={() => setShowSetupToken((prev) => !prev)}
              className="absolute end-3.5 top-[22px] h-11 flex items-center justify-center text-ash hover:text-bone transition-colors focus:outline-none"
              aria-label={showSetupToken ? t("common.hidePassword") : t("common.showPassword")}
            >
              {showSetupToken ? <EyeOffIcon className="h-[18px] w-[18px]" /> : <EyeIcon className="h-[18px] w-[18px]" />}
            </button>
          </div>

          <Button type="submit" variant="primary" className="w-full" loading={submitting}>
            {t("register.submit")}
          </Button>
        </form>
      </AuthCardPanel>

      <AuthFootnote>
        {t("register.alreadySetUp")}{" "}
        <Link to="/admin/login" className="text-brass-dark font-medium hover:underline">
          {t("register.signIn")}
        </Link>
      </AuthFootnote>
    </AuthShell>
  );
}
