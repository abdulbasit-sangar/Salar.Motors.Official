import axios from "axios";
import { getDeviceId } from "../../shared/utils/deviceId.js";
import i18n from "../../i18n/index.js";
import { localizeApiMessage } from "./apiMessages.js";

// Require the API URL in production.
if (import.meta.env.PROD && !import.meta.env.VITE_API_URL) {
  throw new Error(
    "VITE_API_URL is not set. Build with e.g. VITE_API_URL=https://<backend-host>/api npm run build",
  );
}

export const BASE_URL =
  import.meta.env.VITE_API_URL || "http://localhost:5000/api";

export const CSRF_TIMEOUT_MS = 10000;
export const UPLOAD_TIMEOUT_MS = 120000;

// The frontend and backend use different origins.
// Therefore, the frontend cannot read the backend's csrfToken cookie.
// Instead, it receives the token from GET /admin/csrf and stores it in memory.
let csrfTokenCache = null;
let csrfTokenRequest = null;

const ensureCsrfToken = async () => {
  if (csrfTokenCache) {
    return csrfTokenCache;
  }

  // Prevent multiple simultaneous requests for a CSRF token.
  if (csrfTokenRequest) {
    return csrfTokenRequest;
  }

  csrfTokenRequest = (async () => {
    const response = await axios.get(`${BASE_URL}/admin/csrf`, {
      withCredentials: true,
      timeout: CSRF_TIMEOUT_MS,
      headers: {
        Accept: "application/json",
      },
    });

    const token = response.data?.csrfToken;

    if (typeof token !== "string" || token.length === 0) {
      throw new Error(
        "Unable to obtain a CSRF token from the server. Please refresh the page.",
      );
    }

    csrfTokenCache = token;
    return token;
  })();

  try {
    return await csrfTokenRequest;
  } finally {
    csrfTokenRequest = null;
  }
};

// Anonymous favorites use X-Device-Id instead of an authenticated session.
// The backend explicitly exempts these mutations from CSRF protection.
const isAnonymousFavoritesRequest = (config) =>
  /^\/favorites(\/|$)/.test(config.url || "");

// Auth endpoints that must never trigger silent refresh.
const AUTH_ROUTES = {
  superadmin: [
    "/admin/login",
    "/admin/register",
    "/admin/refresh",
  ],
  manager: [
    "/managers/login",
    "/managers/register",
    "/managers/refresh",
    "/managers/verify-email",
    "/managers/resend-verification-otp",
    "/managers/forgot-password",
    "/managers/resend-otp",
    "/managers/verify-reset-otp",
    "/managers/reset-password",
  ],
};

// ─── Session-isolated API clients ────────────────────────────────────────────

const createSessionClient = ({
  role,
  refreshPath,
  logoutEvent,
}) => {
  const instance = axios.create({
    baseURL: BASE_URL,
    withCredentials: true,
    timeout: 15000,
  });

  // Access tokens remain in memory and are never persisted to localStorage.
  let accessToken = null;
  let isRefreshing = false;
  let pendingQueue = [];

  const setAccessToken = (token) => {
    accessToken = token;
  };

  const getAccessToken = () => accessToken;

  const clearAccessToken = () => {
    accessToken = null;
  };

  const flushQueue = (error, token = null) => {
    pendingQueue.forEach(({ resolve, reject }) => {
      if (error) {
        reject(error);
      } else {
        resolve(token);
      }
    });

    pendingQueue = [];
  };

  // ─── Request interceptor ────────────────────────────────────────────────

  instance.interceptors.request.use(async (config) => {
    if (accessToken) {
      config.headers.Authorization = `Bearer ${accessToken}`;
    }

    config.headers["X-Device-Id"] = getDeviceId();

    const method = config.method?.toLowerCase();

    const isUnsafeMethod = [
      "post",
      "put",
      "patch",
      "delete",
    ].includes(method);

    if (
      isUnsafeMethod &&
      !isAnonymousFavoritesRequest(config)
    ) {
      const csrfToken = await ensureCsrfToken();

      // Do not send an unsafe request without its CSRF token.
      if (!csrfToken) {
        throw new Error(
          "CSRF verification failed. Please refresh the page and try again.",
        );
      }

      config.headers["X-CSRF-Token"] = csrfToken;
    }

    return config;
  });

  // ─── Response interceptor: refresh expired access tokens ────────────────

  instance.interceptors.response.use(
    (response) => response,

    async (error) => {
      const originalRequest = error.config;
      const status = error.response?.status;

      const isAuthRoute = AUTH_ROUTES[role].some((path) =>
        originalRequest?.url?.includes(path),
      );

      if (
        status !== 401 ||
        isAuthRoute ||
        !originalRequest ||
        originalRequest._retry
      ) {
        return Promise.reject(error);
      }

      // Wait for the existing refresh request if one is running.
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          pendingQueue.push({ resolve, reject });
        })
          .then((newToken) => {
            originalRequest.headers.Authorization =
              `Bearer ${newToken}`;

            return instance(originalRequest);
          })
          .catch((refreshError) => Promise.reject(refreshError));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const csrfToken = await ensureCsrfToken();

        const { data } = await axios.post(
          `${BASE_URL}${refreshPath}`,
          {},
          {
            withCredentials: true,
            timeout: CSRF_TIMEOUT_MS,
            headers: {
              "X-CSRF-Token": csrfToken,
            },
          },
        );

        const newToken = data?.data?.accessToken;

        if (!newToken) {
          throw new Error(
            "The server did not return a new access token.",
          );
        }

        setAccessToken(newToken);
        flushQueue(null, newToken);

        originalRequest.headers.Authorization =
          `Bearer ${newToken}`;

        return instance(originalRequest);
      } catch (refreshError) {
        flushQueue(refreshError, null);
        setAccessToken(null);

        // Only this role's session is marked as expired.
        window.dispatchEvent(new CustomEvent(logoutEvent));

        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    },
  );

  return {
    role,
    instance,
    refreshPath,
    logoutEvent,
    setAccessToken,
    getAccessToken,
    clearAccessToken,
  };
};

// ─── Create separate sessions ───────────────────────────────────────────────

export const adminSession = createSessionClient({
  role: "superadmin",
  refreshPath: "/admin/refresh",
  logoutEvent: "auth:logout:superadmin",
});

export const managerSession = createSessionClient({
  role: "manager",
  refreshPath: "/managers/refresh",
  logoutEvent: "auth:logout:manager",
});

// ─── Select active API client ────────────────────────────────────────────────

export const getActiveApiClient = () =>
  typeof window !== "undefined" &&
  window.location.pathname.startsWith("/manager/")
    ? managerSession.instance
    : adminSession.instance;

// Backward-compatible API facade.
const delegate = (method) => (...args) =>
  getActiveApiClient()[method](...args);

export const apiClient = {
  get: delegate("get"),
  post: delegate("post"),
  put: delegate("put"),
  patch: delegate("patch"),
  delete: delegate("delete"),
  request: delegate("request"),
};

// ─── API error handling ──────────────────────────────────────────────────────

export const parseApiError = (error) => {
  if (error?.response?.data) {
    const { message, errors, code } = error.response.data;

    return {
      message: message
        ? localizeApiMessage(message)
        : i18n.t("server.generic", { ns: "errors" }),

      errors: Array.isArray(errors)
        ? errors.map(localizeApiMessage)
        : [],

      status: error.response.status,
      // Machine-readable backend code (e.g. EMAIL_NOT_VERIFIED,
      // ACCOUNT_PENDING) so pages can route on it instead of guessing
      // from the status alone.
      code: code || null,
    };
  }

  if (error?.request) {
    return {
      message: i18n.t("server.network", { ns: "errors" }),
      errors: [],
      status: null,
      code: null,
    };
  }

  return {
    message:
      error?.message ||
      i18n.t("server.unexpected", { ns: "errors" }),
    errors: [],
    status: null,
    code: null,
  };
};