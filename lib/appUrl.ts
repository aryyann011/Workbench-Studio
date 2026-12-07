const LOCAL_HOST_PATTERN = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  const protocol = LOCAL_HOST_PATTERN.test(trimmed) ? "http" : "https";
  return `${protocol}://${trimmed}`;
}

/**
 * Returns the app's base URL with a guaranteed scheme and no trailing slash.
 * Works in both server and client code.
 */
export function getAppBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return normalizeBaseUrl(configured);
  }

  if (typeof window !== "undefined" && window.location.origin) {
    return normalizeBaseUrl(window.location.origin);
  }

  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    return normalizeBaseUrl(vercelUrl);
  }

  return "http://localhost:3000";
}

export function getShareUrl(shareToken: string): string {
  return `${getAppBaseUrl()}/share/${shareToken}`;
}
