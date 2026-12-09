import jwt from "jsonwebtoken";
import Admin, { accountStatusFor } from "../models/admin.model.js";
import { ApiError } from "../utils/apiHelpers.js";
import { asyncHandler } from "../utils/apiHelpers.js";

/**
 * verifyJWT — protects admin-only routes.
 * SECURITY FIXES:
 * - Pins algorithms to HS256 (no alg confusion).
 * - Re-checks the account status on every request: unverified and
 *   deactivated accounts are refused; pending managers authenticate
 *   (their restricted session) and are then held back by
 *   requireActiveAccount on business routes.
 * - Re-checks tokenVersion: password change, reset, logout and
 *   deactivation increment tokenVersion, which instantly revokes
 *   previously issued access tokens (previously they lived up to 15m).
 * - Role is still taken from the DB document, never from client input.
 */
export const verifyJWT = asyncHandler(async (req, res, next) => {
  const authHeader = req.headers["authorization"];
  const token =
    authHeader && authHeader.startsWith("Bearer ")
      ? authHeader.split(" ")[1]
      : null;

  if (!token) {
    throw new ApiError(401, "Access token is missing");
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, {
      algorithms: ["HS256"],
    });
  } catch (err) {
    if (err.name === "TokenExpiredError") {
      throw new ApiError(401, "Access token has expired — please refresh");
    }
    throw new ApiError(401, "Invalid access token");
  }

  const admin = await Admin.findById(decoded._id);
  if (!admin) {
    throw new ApiError(401, "Admin account not found");
  }
  const status = accountStatusFor(admin);
  if (status === "unverified") {
    throw new ApiError(403, "Admin email has not been verified", [], "EMAIL_NOT_VERIFIED");
  }
  if (status === "deactivated") {
    throw new ApiError(403, "Admin account has been deactivated", [], "ACCOUNT_DEACTIVATED");
  }
  // "pending" and "active" authenticate here. Because the status is
  // re-read from the database on every request, activation (or
  // deactivation) takes effect immediately, without a new login.
  // tokenVersion is 0 for accounts created before this fix.
  const tokenVersion = admin.tokenVersion ?? 0;
  if (decoded.tokenVersion !== undefined && decoded.tokenVersion !== tokenVersion) {
    throw new ApiError(401, "Access token has been revoked");
  }
  // Tokens issued before tokenVersion existed carry no version field;
  // they are still accepted once, then replaced on next login/refresh.
  // To force immediate revocation for all old tokens, set every admin's
  // tokenVersion to 1 in a one-off migration and require the field above.

  req.admin = admin.toPublicJSON();
  req.accountStatus = status;
  next();
});

/**
 * requireActiveAccount — MUST be used after verifyJWT.
 * Lets only fully active accounts through. A pending manager's session
 * may reach /me, /logout and /refresh, but every business route
 * (listings, dashboard data, password change) sits behind this guard,
 * so "pending" is enforced by the server, not just hidden in the UI.
 */
export const requireActiveAccount = (req, res, next) => {
  if (!req.admin) {
    throw new ApiError(401, "Authentication required");
  }
  if (req.accountStatus === "pending") {
    throw new ApiError(
      403,
      "Your account is pending approval. Listings stay disabled until an admin activates your account.",
      [],
      "ACCOUNT_PENDING",
    );
  }
  if (req.accountStatus === "deactivated") {
    throw new ApiError(403, "Admin account has been deactivated", [], "ACCOUNT_DEACTIVATED");
  }
  next();
};

/**
 * requireRole — MUST be used after verifyJWT.
 */
export const requireRole = (...allowedRoles) => (req, res, next) => {
  if (!req.admin) {
    throw new ApiError(401, "Authentication required");
  }
  if (!allowedRoles.includes(req.admin.role)) {
    throw new ApiError(403, "You do not have permission to perform this action");
  }
  next();
};
