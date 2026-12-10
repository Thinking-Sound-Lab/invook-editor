// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
  emailCode,
  expiresSoon,
  nameForUser,
  oauthFailure,
  tokenExpiresAt,
  tokenSubject,
} from "./sign-in-details";

const jwt = (claims: object) =>
  [
    "eyJhbGciOiJFUzI1NiJ9",
    Buffer.from(JSON.stringify(claims)).toString("base64url"),
    "c2lnbmF0dXJl",
  ].join(".");

describe("sign-in details", () => {
  it("reads when an access token expires, and ignores local keys", () => {
    expect(tokenExpiresAt(jwt({ sub: "u1", exp: 1_800_000_000 }))).toBe(1_800_000_000_000);
    expect(tokenExpiresAt("inv_abc123")).toBeNull();
    expect(tokenExpiresAt("a.not-json.c")).toBeNull();
    // Expires at 1,000,000 ms: 50 s after "now", inside the default minute.
    const token = jwt({ sub: "u1", exp: 1000 });
    expect(expiresSoon(token, 950_000)).toBe(true);
    expect(expiresSoon(token, 950_000, 10_000)).toBe(false);
    expect(tokenSubject(token)).toBe("u1");
    expect(tokenSubject("inv_abc123")).toBeNull();
    expect(expiresSoon("inv_abc123", Date.now())).toBe(false);
  });

  it("names a new person from Google, else from their email", () => {
    expect(nameForUser({ email: "ada@example.com", user_metadata: { full_name: " Ada L " } })).toBe(
      "Ada L",
    );
    expect(nameForUser({ email: "ada@example.com", user_metadata: { name: "Ada" } })).toBe("Ada");
    expect(nameForUser({ email: "ada@example.com", user_metadata: {} })).toBe("ada");
    expect(nameForUser({ email: null })).toBe("You");
  });

  it("explains a sign-in that came back with an error", () => {
    expect(oauthFailure(new URLSearchParams("code=abc"))).toBeNull();
    expect(oauthFailure(new URLSearchParams("error=access_denied"))).toBe(
      "Google sign-in was cancelled.",
    );
    expect(
      oauthFailure(
        new URLSearchParams("error=server_error&error_description=Unable+to+exchange+code"),
      ),
    ).toBe("Unable to exchange code");
  });
});

describe("emailCode", () => {
  it("reads six digits, as typed or pasted with spaces or a dash", () => {
    expect(emailCode("123456")).toBe("123456");
    expect(emailCode(" 123 456 ")).toBe("123456");
    expect(emailCode("123-456")).toBe("123456");
  });

  it("refuses anything that is not exactly six digits", () => {
    for (const value of ["", "12345", "1234567", "12a456", "one two"]) {
      expect(emailCode(value)).toBeNull();
    }
  });
});
