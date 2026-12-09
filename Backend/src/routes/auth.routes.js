import { Router } from "express";
import { requireSetupToken } from "../middlewares/setup.middleware.js";

import {
  loginAdmin,
  logoutAdmin,
  refreshAccessToken,
  getMe,
  registerAdmin,
  changePassword,
  forgotPassword,
  resendOtp,
  verifyResetOtp,
  resetPassword,
} from "../controllers/auth.controller.js";

import {
  verifyJWT,
  requireRole,
  requireActiveAccount,
} from "../middlewares/auth.middleware.js";

import {
  validateLogin,
  validateRegister,
  validateChangePassword,
  validateForgotPassword,
  validateVerifyOtp,
  validateResetPassword,
} from "../validators/auth.validator.js";

import {
  authLimiter,
  otpRequestLimiter,
  otpResendLimiter,
  otpVerifyLimiter,
  refreshLimiter,
  resetPasswordLimiter,
  adminRegisterLimiter,
} from "../middlewares/rateLimiter.middleware.js";

const router = Router();

// Return the CSRF token to the frontend.
// csrfProtection runs globally before this route.
router.get("/csrf", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.status(200).json({
    success: true,
    csrfToken: req.csrfToken,
  });
});

// Admin registration
router.post(
  "/register",
  adminRegisterLimiter,
  requireSetupToken,
  validateRegister,
  registerAdmin,
);

// Admin login
router.post(
  "/login",
  authLimiter,
  validateLogin,
  loginAdmin,
);

// Refresh session
router.post(
  "/refresh",
  refreshLimiter,
  refreshAccessToken,
);

// Password recovery
router.post(
  "/forgot-password",
  otpRequestLimiter,
  validateForgotPassword,
  forgotPassword,
);

router.post(
  "/resend-otp",
  otpResendLimiter,
  validateForgotPassword,
  resendOtp,
);

router.post(
  "/verify-reset-otp",
  otpVerifyLimiter,
  validateVerifyOtp,
  verifyResetOtp,
);

router.post(
  "/reset-password",
  resetPasswordLimiter,
  validateResetPassword,
  resetPassword,
);

// Superadmin-only routes
router.post(
  "/logout",
  verifyJWT,
  requireRole("superadmin"),
  logoutAdmin,
);

router.get(
  "/me",
  verifyJWT,
  requireRole("superadmin"),
  getMe,
);

router.patch(
  "/change-password",
  verifyJWT,
  requireActiveAccount,
  validateChangePassword,
  changePassword,
);

export default router;