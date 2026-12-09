import Admin, { accountStatusFor } from "../models/admin.model.js";
import EmailVerificationOtp from "../models/emailVerificationOtp.model.js";
import PasswordResetOtp from "../models/passwordResetOtp.model.js";
import { ApiError } from "../utils/apiHelpers.js";
import { generateOtp, hashSecret, safeCompareHashes } from "../utils/otpUtils.js";
import { sendManagerVerificationOtpEmail } from "./email.service.js";

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes - email delivery + typing time; matches the model's 600s TTL index.
const MAX_OTP_ATTEMPTS = 5;

// Sends a fresh verification code and reports whether the email went
// out (true) or not (false). It never throws for a failed send:
// registration creates the account first, so a throw here would strand
// the manager on the register form, and a retry would hit the 409
// duplicate-email error with no way to reach the verification step.
// The caller reports the failure; the frontend moves to the verify
// step, where Resend OTP is available.
const issueVerificationOtp = async (adminId, email) => {
  const otp = generateOtp();
  const otpHash = hashSecret(otp);
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);

  await EmailVerificationOtp.deleteMany({ adminId, used: false });

  await EmailVerificationOtp.create({
    adminId,
    otpHash,
    expiresAt,
    attempts: 0,
    used: false,
  });

  try {
    await sendManagerVerificationOtpEmail({ to: email, otp });
    return true;
  } catch (err) {
    console.error(`Failed to send manager verification OTP email: ${err.message}`);
    return false;
  }
};

// SECURITY FIX — the audit's highest-severity finding:
// Previously a stranger could self-register, verify their own email,
// and immediately log in as a manager with full catalogue control.
// Now registration creates an INACTIVE manager. Email verification
// alone does NOT activate the account. A superadmin must activate it
// via PATCH /api/managers/:id/activate (already superadmin-only).
// Existing managers are unaffected: their isActive is already true.
//
// Account lifecycle: unverified (registered, OTP not yet confirmed)
// -> pending (email verified, waiting for activation; restricted
// session) -> active (superadmin activated) -> deactivated.
export const registerManagerService = async ({ username, email, password }) => {
  const normalizedEmail = String(email || "").trim().toLowerCase();

  // An unverified manager registering again (closed tab, lost email,
  // expired code) must not dead-end at a 409: re-issue a fresh code and
  // let them continue to the verify step. The stored username/password
  // are NOT overwritten — the OTP goes to the account's email, so only
  // the email owner can complete verification, and a stranger cannot
  // hijack or lock the account by re-registering it.
  const resumeUnverified = async (account) => {
    const emailSent = await issueVerificationOtp(account._id, account.email);
    return {
      message: "A new verification code has been sent. Please check your email.",
      email: account.email,
      emailSent,
      resumed: true,
    };
  };

  const existing = await Admin.findOne({ email: normalizedEmail });
  if (existing) {
    if (existing.role === "manager" && !existing.emailVerified) {
      return resumeUnverified(existing);
    }
    throw new ApiError(409, "Registration could not be completed with these details");
  }

  let manager;
  try {
    manager = await Admin.create({
      username,
      email: normalizedEmail,
      password,
      role: "manager",
      emailVerified: false,
      isActive: false, // Pending superadmin activation — security fix.
    });
  } catch (err) {
    if (err?.code === 11000) {
      // Concurrent registration won the race; treat it like the
      // duplicate-email path above.
      const raced = await Admin.findOne({ email: normalizedEmail });
      if (raced && raced.role === "manager" && !raced.emailVerified) {
        return resumeUnverified(raced);
      }
      throw new ApiError(409, "Registration could not be completed with these details");
    }
    throw err;
  }

  const emailSent = await issueVerificationOtp(manager._id, manager.email);

  return {
    message:
      "Manager account created. Please check your email for a verification code. Your account will remain inactive until a superadmin activates it.",
    email: manager.email,
    emailSent,
    resumed: false,
  };
};

export const verifyManagerEmailService = async ({ email, otp }) => {
  const invalidOtpError = () => new ApiError(400, "Invalid or expired verification code");

  const manager = await Admin.findOne({ email, role: "manager" });
  if (!manager) throw invalidOtpError();
  if (manager.emailVerified) {
    throw new ApiError(
      400,
      "This email is already verified. Please log in.",
      [],
      "EMAIL_ALREADY_VERIFIED",
    );
  }

  const record = await EmailVerificationOtp.findOne({
    adminId: manager._id,
    used: false,
  })
    .sort({ createdAt: -1 })
    .select("+otpHash");

  if (!record) throw invalidOtpError();
  if (record.expiresAt.getTime() < Date.now()) throw invalidOtpError();
  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    throw new ApiError(400, "Too many attempts. Please request a new code.");
  }

  const submittedHash = hashSecret(String(otp));
  const isMatch = safeCompareHashes(submittedHash, record.otpHash);

  if (!isMatch) {
    // Atomic increment, not read-modify-write.
    await EmailVerificationOtp.updateOne(
      { _id: record._id, attempts: { $lt: MAX_OTP_ATTEMPTS } },
      { $inc: { attempts: 1 } },
    );
    throw invalidOtpError();
  }

  record.used = true;
  await record.save();

  manager.emailVerified = true;
  await manager.save({ validateBeforeSave: false });

  // The manager document is returned so the controller can sign the
  // manager straight into their restricted pending account. The
  // account stays inactive (isActive false, activatedAt null) until a
  // superadmin activates it.
  return {
    message:
      "Email verified successfully. Your account is pending admin activation — you can sign in, but listings stay disabled until activation.",
    manager,
  };
};

export const resendManagerVerificationOtpService = async ({ email }) => {
  const manager = await Admin.findOne({ email, role: "manager" });
  if (manager && !manager.emailVerified) {
    await issueVerificationOtp(manager._id, manager.email);
  }
  return {
    message: "If a pending manager account exists for this email, a new verification code has been sent.",
  };
};

const MANAGER_FIELDS =
  "username email role isActive emailVerified activatedAt lastLogin createdAt";

export const getAllManagersService = async () => {
  const managers = await Admin.find({ role: "manager" })
    .select(MANAGER_FIELDS)
    .sort({ createdAt: -1 })
    .lean();
  return {
    managers: managers.map((manager) => ({
      ...manager,
      accountStatus: accountStatusFor(manager),
    })),
  };
};

export const getManagerByIdService = async (id) => {
  const manager = await Admin.findOne({ _id: id, role: "manager" })
    .select(MANAGER_FIELDS)
    .lean();
  if (!manager) throw new ApiError(404, "Manager not found");
  return { ...manager, accountStatus: accountStatusFor(manager) };
};

export const setManagerActiveStatusService = async (id, isActive) => {
  const manager = await Admin.findOne({ _id: id, role: "manager" });
  if (!manager) throw new ApiError(404, "Manager not found");

  if (isActive) {
    // Activation must never bypass email verification: the manager
    // proves control of their email with the OTP first, then waits as
    // "pending" for this activation.
    if (!manager.emailVerified) {
      throw new ApiError(
        400,
        "Manager must verify their email before activation",
        [],
        "MANAGER_NOT_VERIFIED",
      );
    }
    manager.isActive = true;
    if (!manager.activatedAt) manager.activatedAt = new Date();
  } else {
    manager.isActive = false;
    // A legacy manager who was active before activatedAt existed must
    // become "deactivated", not fall back to "pending".
    if (!manager.activatedAt) {
      manager.activatedAt = manager.lastLogin || new Date();
    }
    manager.refreshToken = undefined;
    manager.tokenVersion = (manager.tokenVersion ?? 0) + 1;
  }
  await manager.save({ validateBeforeSave: false });

  return manager.toPublicJSON();
};

export const deleteManagerService = async (id) => {
  const manager = await Admin.findOne({ _id: id, role: "manager" });
  if (!manager) throw new ApiError(404, "Manager not found");
  await Admin.findByIdAndDelete(id);
  // Remove the manager's outstanding codes so no orphan OTP records
  // outlive the account.
  await EmailVerificationOtp.deleteMany({ adminId: id });
  await PasswordResetOtp.deleteMany({ adminId: id });
};
