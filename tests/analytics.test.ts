import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GA_MEASUREMENT_ID, GA_SCRIPT_ID, initAnalytics, trackPageView } from "@/lib/analytics";

describe("Google Analytics 4 (src/lib/analytics.ts)", () => {
  const originalProd = import.meta.env.PROD;

  beforeEach(() => {
    delete window.__relayGaInitialized;
    delete window.gtag;
    window.dataLayer = [];
    document.head.innerHTML = "";
    document.title = "The Relay Test";
    (import.meta.env as { PROD: boolean }).PROD = true;
  });

  afterEach(() => {
    (import.meta.env as { PROD: boolean }).PROD = originalProd;
    vi.restoreAllMocks();
  });

  it("does nothing when not in production", () => {
    (import.meta.env as { PROD: boolean }).PROD = false;

    initAnalytics();
    trackPageView("/opportunities", "?page=2");

    expect(window.__relayGaInitialized).toBeUndefined();
    expect(window.gtag).toBeUndefined();
    expect(window.dataLayer).toHaveLength(0);
    expect(document.getElementById(GA_SCRIPT_ID)).toBeNull();
  });

  it("pushes Arguments objects (not plain Arrays) onto window.dataLayer", () => {
    initAnalytics();

    expect(window.__relayGaInitialized).toBe(true);
    expect(window.dataLayer.length).toBe(2);

    for (const entry of window.dataLayer) {
      expect(Array.isArray(entry)).toBe(false);
      expect(Object.prototype.toString.call(entry)).toBe("[object Arguments]");
    }

    expect(Array.from(window.dataLayer[0] as ArrayLike<unknown>)[0]).toBe("js");
    expect(Array.from(window.dataLayer[1] as ArrayLike<unknown>)).toEqual([
      "config",
      GA_MEASUREMENT_ID,
      { send_page_view: false },
    ]);
  });

  it("injects the gtag.js script once and avoids duplicating an existing tag", () => {
    initAnalytics();
    initAnalytics();

    const scripts = document.head.querySelectorAll(
      `script[src*="googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}"]`,
    );
    expect(scripts).toHaveLength(1);
    expect((scripts[0] as HTMLScriptElement).async).toBe(true);
    expect(scripts[0].id).toBe(GA_SCRIPT_ID);
  });

  it("does not inject a duplicate script if SSR already rendered it", () => {
    const existing = document.createElement("script");
    existing.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
    document.head.appendChild(existing);

    initAnalytics();

    const scripts = document.head.querySelectorAll(
      `script[src*="googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}"]`,
    );
    expect(scripts).toHaveLength(1);
  });

  it("tracks page_view events as Arguments objects with normalized search strings", () => {
    trackPageView("/opportunities", "?category=saas");
    trackPageView("/insights", "tag=growth");
    trackPageView("/dashboard", { tab: "active" });

    const pageViews = window.dataLayer
      .map((entry) => Array.from(entry as ArrayLike<unknown>))
      .filter((args) => args[0] === "event" && args[1] === "page_view");

    expect(pageViews).toHaveLength(3);
    expect(pageViews[0][2]).toEqual({
      page_title: "The Relay Test",
      page_location: `${window.location.origin}/opportunities?category=saas`,
      page_path: "/opportunities?category=saas",
    });
    expect(pageViews[1][2]).toEqual({
      page_title: "The Relay Test",
      page_location: `${window.location.origin}/insights?tag=growth`,
      page_path: "/insights?tag=growth",
    });
    expect(pageViews[2][2]).toEqual({
      page_title: "The Relay Test",
      page_location: `${window.location.origin}/dashboard?tab=active`,
      page_path: "/dashboard?tab=active",
    });
  });
});
