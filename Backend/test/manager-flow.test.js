// Manager account lifecycle — unverified -> pending -> active ->
// deactivated, plus the one-time superadmin registration rules.
// No database needed: the Admin and EmailVerificationOtp models are
// mocked, real JWTs are signed with test secrets, and SMTP points at a
// dead local port so OTP "sends" fail fast and are caught by the
// service (emailSent: false), exactly like a real SMTP outage.
import test, { mock, afterEach } from "node:test";
import assert from "node:assert/strict";

process.env.ACCESS_TOKEN_SECRET ||= "test-access-secret";
process.env.REFRESH_TOKEN_SECRET ||= "test-refresh-secret";
process.env.IMAGEKIT_PUBLIC_KEY ||= "test_public";
process.env.IMAGEKIT_PRIVATE_KEY ||= "test_private";
process.env.IMAGEKIT_URL_ENDPOINT ||= "https://ik.imagekit.io/test";
process.env.SMTP_HOST = "127.0.0.1";
process.env.SMTP_PORT = "1";
process.env.SMTP_USER = "test";
process.env.SMTP_PASS = "test";
process.env.SMTP_FROM = "test@test.local";

const { default: Admin, accountStatusFor } =
  await import("../src/models/admin.model.js");
const { default: EmailVerificationOtp } =
  await import("../src/models/emailVerificationOtp.model.js");
const { generateTokenPair } = await import("../src/utils/tokenUtils.js");
const { hashSecret } = await import("../src/utils/otpUtils.js");
const authService = await import("../src/services/auth.service.js");
const managerService = await import("../src/services/manager.service.js");
const managerController =
  await import("../src/controllers/manager.controller.js");
const { verifyJWT, requireActiveAccount } =
  await import("../src/middlewares/auth.middleware.js");

afterEach(() => mock.restoreAll());

// ── helpers ──────────────────────────────────────────────────────────────────

// Minimal thenable stand-in for a Mongoose Query (supports .select()
// and .sort() chains).
const query = (result) => {
  const q = {
    select: () => q,
    sort: () => q,
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
  return q;
};

const makeDoc = ({
  _id = "mgr1",
  username = "manager-one",
  email = "manager@test.local",
  role = "manager",
  isActive = false,
  emailVerified = true,
  activatedAt = null,
  lastLogin = null,
  refreshToken = undefined,
} = {}) => ({
  _id,
  username,
  email,
  role,
  isActive,
  emailVerified,
  activatedAt,
  lastLogin,
  refreshToken,
  tokenVersion: 0,
  failedLoginAttempts: 0,
  lockoutUntil: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  toPublicJSON() {
    return {
      _id: this._id,
      username: this.username,
      email: this.email,
      role: this.role,
      isActive: this.isActive,
      emailVerified: this.emailVerified,
      accountStatus: accountStatusFor(this),
      activatedAt: this.activatedAt ?? null,
      lastLogin: this.lastLogin,
      createdAt: this.createdAt,
    };
  },
  async isPasswordCorrect() {
    return true;
  },
  async save() {
    return this;
  },
});

const mockOtpStore = (record = null) => {
  mock.method(EmailVerificationOtp, "deleteMany", async () => ({}));
  mock.method(EmailVerificationOtp, "create", async () => ({}));
  mock.method(EmailVerificationOtp, "findOne", () => query(record));
  mock.method(EmailVerificationOtp, "updateOne", async () => ({}));
};

const runMiddleware = (mw, req) =>
  new Promise((resolve) => mw(req, {}, (err) => resolve(err)));

const mockRes = () => {
  const res = {
    statusCode: null,
    cookies: {},
    cleared: [],
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    cookie(n, v) {
      this.cookies[n] = v;
      return this;
    },
    clearCookie(n) {
      this.cleared.push(n);
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  };
  return res;
};

const callController = (controllerFn, req) =>
  new Promise((resolve, reject) => {
    const res = mockRes();
    res.json = (body) => {
      res.body = body;
      resolve(res);
      return res;
    };
    const next = (err) => {
      if (err) reject(err);
      else resolve(res);
    };
    try {
      controllerFn(req, res, next);
    } catch (e) {
      reject(e);
    }
  });

const tokenPairFor = (role, id) =>
  generateTokenPair({
    _id: id,
    email: `${id}@test.local`,
    role,
    tokenVersion: 0,
  });

// ── account status derivation ────────────────────────────────────────────────

test("accountStatusFor covers the four states", () => {
  assert.equal(
    accountStatusFor({ role: "manager", emailVerified: false, isActive: false, activatedAt: null }),
    "unverified",
  );
  assert.equal(
    accountStatusFor({ role: "manager", emailVerified: true, isActive: false, activatedAt: null }),
    "pending",
  );
  assert.equal(
    accountStatusFor({ role: "manager", emailVerified: true, isActive: true, activatedAt: new Date() }),
    "active",
  );
  assert.equal(
    accountStatusFor({ role: "manager", emailVerified: true, isActive: false, activatedAt: new Date() }),
    "deactivated",
  );
  // A superadmin is never pending.
  assert.equal(
    accountStatusFor({ role: "superadmin", emailVerified: true, isActive: false, activatedAt: null }),
    "deactivated",
  );
});

// ── one-time superadmin registration ─────────────────────────────────────────

test("admin registration succeeds when only managers exist", async () => {
  mock.method(Admin, "countDocuments", async (filter) =>
    filter?.role === "superadmin" ? 0 : 3,
  );
  mock.method(Admin, "findOne", () => query(null));
  mock.method(Admin, "create", async (obj) =>
    makeDoc({ _id: "admin1", ...obj }),
  );

  const { admin, accessToken } = await authService.registerAdminService({
    username: "main-admin",
    email: "admin@test.local",
    password: "password-123",
  });

  assert.equal(admin.role, "superadmin");
  assert.equal(admin.accountStatus, "active");
  assert.ok(accessToken);
});

test("admin registration is blocked once a superadmin exists", async () => {
  mock.method(Admin, "countDocuments", async () => 1);

  await assert.rejects(
    authService.registerAdminService({
      username: "second-admin",
      email: "second@test.local",
      password: "password-123",
    }),
    (err) => err.statusCode === 403 && err.code === "ADMIN_ALREADY_EXISTS",
  );
});

test("admin registration refuses an email that belongs to a manager", async () => {
  mock.method(Admin, "countDocuments", async () => 0);
  mock.method(Admin, "findOne", () => query(makeDoc({})));

  await assert.rejects(
    authService.registerAdminService({
      username: "main-admin",
      email: "manager@test.local",
      password: "password-123",
    }),
    (err) => err.statusCode === 409,
  );
});

// ── manager registration ─────────────────────────────────────────────────────

test("re-registering an unverified manager resumes with a fresh code", async () => {
  const unverified = makeDoc({ emailVerified: false });
  mock.method(Admin, "findOne", () => query(unverified));
  const create = mock.method(Admin, "create", async () => makeDoc({}));
  mockOtpStore();

  const result = await managerService.registerManagerService({
    username: "manager-one",
    email: "Manager@Test.Local",
    password: "password-123",
  });

  assert.equal(result.resumed, true);
  assert.equal(result.email, "manager@test.local");
  assert.equal(create.mock.callCount(), 0);
});

test("registering over a verified account still returns the generic 409", async () => {
  mock.method(Admin, "findOne", () => query(makeDoc({ emailVerified: true })));
  mockOtpStore();

  await assert.rejects(
    managerService.registerManagerService({
      username: "manager-one",
      email: "manager@test.local",
      password: "password-123",
    }),
    (err) => err.statusCode === 409,
  );
});

// ── email verification ───────────────────────────────────────────────────────

test("verifying the OTP moves the manager to pending and signs them in", async () => {
  const manager = makeDoc({ emailVerified: false });
  const record = {
    adminId: manager._id,
    otpHash: hashSecret("123456"),
    expiresAt: new Date(Date.now() + 60_000),
    attempts: 0,
    used: false,
    async save() {
      return this;
    },
  };
  mock.method(Admin, "findOne", () => query(manager));
  mockOtpStore(record);

  const res = await callController(managerController.verifyManagerEmail, {
    body: { email: "manager@test.local", otp: "123456" },
  });

  assert.equal(res.statusCode, 200);
  assert.equal(manager.emailVerified, true);
  assert.equal(manager.isActive, false);
  assert.equal(res.body.data.admin.accountStatus, "pending");
  assert.ok(res.body.data.accessToken);
  assert.ok(res.cookies["managerRefreshToken"]);
  assert.ok(!("adminRefreshToken" in res.cookies));
});

// ── login by status ──────────────────────────────────────────────────────────

test("a pending manager can log in and receives a restricted session", async () => {
  const pending = makeDoc({});
  mock.method(Admin, "findOne", () => query(pending));

  const { admin, accessToken, refreshToken } =
    await authService.loginAdminService({
      email: "manager@test.local",
      password: "pw",
      expectedRole: "manager",
    });

  assert.equal(admin.accountStatus, "pending");
  assert.ok(accessToken);
  assert.ok(refreshToken);
});

test("a deactivated manager cannot log in", async () => {
  const deactivated = makeDoc({ activatedAt: new Date() });
  mock.method(Admin, "findOne", () => query(deactivated));

  await assert.rejects(
    authService.loginAdminService({
      email: "manager@test.local",
      password: "pw",
      expectedRole: "manager",
    }),
    (err) => err.statusCode === 403 && err.code === "ACCOUNT_DEACTIVATED",
  );
});

test("an unverified manager cannot log in", async () => {
  const unverified = makeDoc({ emailVerified: false });
  mock.method(Admin, "findOne", () => query(unverified));

  await assert.rejects(
    authService.loginAdminService({
      email: "manager@test.local",
      password: "pw",
      expectedRole: "manager",
    }),
    (err) => err.statusCode === 403 && err.code === "EMAIL_NOT_VERIFIED",
  );
});

// ── request authorization ────────────────────────────────────────────────────

test("pending managers authenticate but are blocked from business routes", async () => {
  const pending = makeDoc({});
  mock.method(Admin, "findById", () => query(pending));
  const pair = tokenPairFor("manager", "mgr1");

  const req = { headers: { authorization: `Bearer ${pair.accessToken}` } };
  const err = await runMiddleware(verifyJWT, req);
  assert.equal(err, undefined);
  assert.equal(req.accountStatus, "pending");
  assert.equal(req.admin.accountStatus, "pending");

  assert.throws(
    () => requireActiveAccount(req, {}, () => {}),
    (e) => e.statusCode === 403 && e.code === "ACCOUNT_PENDING",
  );
});

test("active managers pass both guards; deactivated managers fail verifyJWT", async () => {
  const pair = tokenPairFor("manager", "mgr1");

  const active = makeDoc({ isActive: true, activatedAt: new Date() });
  mock.method(Admin, "findById", () => query(active));
  const activeReq = { headers: { authorization: `Bearer ${pair.accessToken}` } };
  assert.equal(await runMiddleware(verifyJWT, activeReq), undefined);
  let nextCalled = false;
  requireActiveAccount(activeReq, {}, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);

  mock.restoreAll();
  const deactivated = makeDoc({ activatedAt: new Date() });
  mock.method(Admin, "findById", () => query(deactivated));
  const err = await runMiddleware(verifyJWT, {
    headers: { authorization: `Bearer ${pair.accessToken}` },
  });
  assert.equal(err.statusCode, 403);
  assert.equal(err.code, "ACCOUNT_DEACTIVATED");
});

// ── refresh by status ────────────────────────────────────────────────────────

test("a pending manager can refresh; a deactivated manager cannot", async () => {
  const pair = tokenPairFor("manager", "mgr1");

  const pending = makeDoc({ refreshToken: hashSecret(pair.refreshToken) });
  mock.method(Admin, "findById", () => query(pending));
  const out = await authService.refreshAccessTokenService(
    pair.refreshToken,
    "manager",
  );
  assert.ok(out.accessToken);

  mock.restoreAll();
  const deactivated = makeDoc({
    activatedAt: new Date(),
    refreshToken: hashSecret(pair.refreshToken),
  });
  mock.method(Admin, "findById", () => query(deactivated));
  await assert.rejects(
    authService.refreshAccessTokenService(pair.refreshToken, "manager"),
    (err) => err.statusCode === 401,
  );
});

// ── activation rules ─────────────────────────────────────────────────────────

test("an unverified manager cannot be activated", async () => {
  mock.method(Admin, "findOne", () => query(makeDoc({ emailVerified: false })));

  await assert.rejects(
    managerService.setManagerActiveStatusService("mgr1", true),
    (err) => err.statusCode === 400 && err.code === "MANAGER_NOT_VERIFIED",
  );
});

test("activating a verified pending manager stamps activatedAt", async () => {
  const pending = makeDoc({});
  mock.method(Admin, "findOne", () => query(pending));

  const updated = await managerService.setManagerActiveStatusService("mgr1", true);

  assert.equal(pending.isActive, true);
  assert.ok(pending.activatedAt instanceof Date);
  assert.equal(updated.accountStatus, "active");
});

test("deactivating a legacy active manager backfills activatedAt", async () => {
  const lastLogin = new Date("2026-02-01T00:00:00Z");
  const legacy = makeDoc({ isActive: true, activatedAt: null, lastLogin });
  mock.method(Admin, "findOne", () => query(legacy));

  const updated = await managerService.setManagerActiveStatusService("mgr1", false);

  assert.equal(legacy.isActive, false);
  assert.equal(legacy.activatedAt, lastLogin);
  assert.equal(updated.accountStatus, "deactivated");
});
