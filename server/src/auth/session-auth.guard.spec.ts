import { describe, expect, it } from "vitest";
import { extractSessionToken } from "./session-auth.guard.js";

const request = (headers: Record<string, string>) => ({ headers });

describe("extractSessionToken", () => {
  it("reads the session cookie among others", () => {
    expect(
      extractSessionToken(request({ cookie: "theme=dark; leaf_root_session=abc123; other=1" })),
    ).toBe("abc123");
  });

  it("reads a bearer token case-insensitively", () => {
    expect(extractSessionToken(request({ authorization: "Bearer tok" }))).toBe("tok");
    expect(extractSessionToken(request({ authorization: "bearer tok" }))).toBe("tok");
  });

  it("prefers Authorization over a stale cookie", () => {
    expect(
      extractSessionToken(
        request({ authorization: "Bearer fresh", cookie: "leaf_root_session=stale" }),
      ),
    ).toBe("fresh");
  });

  it("ignores a non-Bearer Authorization header so it cannot hide the session cookie", () => {
    expect(
      extractSessionToken(request({ authorization: "Basic abc", cookie: "leaf_root_session=live" })),
    ).toBe("live");
    expect(extractSessionToken(request({ authorization: "Basic abc" }))).toBeUndefined();
  });

  it("reads only the cookie name it is given (the __Host- name in production)", () => {
    const both = request({ cookie: "leaf_root_session=plain; __Host-leaf_root_session=host" });
    expect(extractSessionToken(both, "__Host-leaf_root_session")).toBe("host");
    expect(extractSessionToken(request({ cookie: "leaf_root_session=plain" }), "__Host-leaf_root_session")).toBeUndefined();
  });

  it("treats a cookie with invalid percent-encoding as no credentials instead of throwing", () => {
    expect(
      extractSessionToken(request({ cookie: "leaf_root_session=%E0%A4%A" })),
    ).toBeUndefined();
    expect(extractSessionToken(request({ cookie: "leaf_root_session=%" }))).toBeUndefined();
  });

  it("returns undefined without credentials or with a similarly named cookie", () => {
    expect(extractSessionToken(request({}))).toBeUndefined();
    expect(extractSessionToken(request({ cookie: "xleaf_root_session=nope" }))).toBeUndefined();
    expect(extractSessionToken(request({ authorization: "Bearer" }))).toBeUndefined();
  });
});
