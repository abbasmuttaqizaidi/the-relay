/**
 * Google Analytics 4 — production-only tracking for The Relay.
 *
 * Measurement ID: G-CTQSXFFG6G
 */

export const GA_MEASUREMENT_ID = "G-CTQSXFFG6G";
export const GA_SCRIPT_ID = "relay-google-analytics";

declare global {
  interface Window {
    dataLayer: unknown[];
    gtag?: (...args: unknown[]) => void;
    __relayGaInitialized?: boolean;
  }
}

export function initAnalytics(): void {
  if (typeof window === "undefined" || !import.meta.env.PROD) return;
  if (window.__relayGaInitialized) return;

  window.dataLayer = window.dataLayer || [];

  if (!window.gtag) {
    window.gtag = function () {
      // gtag.js only processes Arguments objects pushed to dataLayer, not plain Arrays.
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer.push(arguments);
    };
  }

  if (
    !document.getElementById(GA_SCRIPT_ID) &&
    !document.querySelector(`script[src*="googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}"]`)
  ) {
    const script = document.createElement("script");
    script.id = GA_SCRIPT_ID;
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;

    document.head.appendChild(script);
  }

  window.gtag("js", new Date());

  window.gtag("config", GA_MEASUREMENT_ID, {
    send_page_view: false,
  });

  window.__relayGaInitialized = true;
}

export function trackPageView(
  pathname: string,
  search: string | Record<string, unknown> = "",
): void {
  if (typeof window === "undefined" || !import.meta.env.PROD) return;

  initAnalytics();

  let searchStr = "";
  if (typeof search === "string") {
    searchStr = search && !search.startsWith("?") ? `?${search}` : search;
  } else if (search && typeof search === "object" && Object.keys(search).length > 0) {
    searchStr = `?${new URLSearchParams(search as Record<string, string>).toString()}`;
  }

  window.gtag?.("event", "page_view", {
    page_title: document.title,
    page_location: `${window.location.origin}${pathname}${searchStr}`,
    page_path: `${pathname}${searchStr}`,
  });
}
