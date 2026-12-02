import { describe, it, expect } from "vitest";
import { hasActiveClerkSessionCookie } from "../src/lib/clerk-cookie";

describe("Root Entry Clerk Cookie Detection (Zero-Flash Public vs Logged-In)", () => {
  it("treats empty cookies and explicitly signed-out __client_uat=0 as public", () => {
    expect(hasActiveClerkSessionCookie("")).toBe(false);
    expect(hasActiveClerkSessionCookie(undefined)).toBe(false);
    expect(hasActiveClerkSessionCookie("__client_uat=0")).toBe(false);
    expect(hasActiveClerkSessionCookie("__client_uat=0; __session=")).toBe(false);
    expect(hasActiveClerkSessionCookie("__client_uat_dGhl=0; foo=bar")).toBe(false);
    // Even if a stale leftover __session cookie remains alongside __client_uat=0,
    // Clerk explicitly treats __client_uat=0 as logged-out.
    expect(
      hasActiveClerkSessionCookie(
        "__client_uat=0; __session=eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc",
      ),
    ).toBe(false);
  });

  it("detects active standard and instance-suffixed Clerk sessions", () => {
    expect(hasActiveClerkSessionCookie("__client_uat=1733123456")).toBe(true);
    expect(hasActiveClerkSessionCookie("theme=light; __client_uat_abc12=1733123456")).toBe(true);
    expect(
      hasActiveClerkSessionCookie(
        "__session=eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature",
      ),
    ).toBe(true);
    expect(
      hasActiveClerkSessionCookie(
        "__session_xyz=eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature",
      ),
    ).toBe(true);
  });
});
