import { describe, expect, it } from "vitest";
import { loginIdentity, usernameToEmail, validateImage } from "./gallery-rules";

describe("upload rules", () => {
  it("rejects images over 10 MB", () => {
    expect(validateImage({ type: "image/jpeg", size: 10 * 1024 * 1024 + 1 })).not.toBeNull();
    expect(validateImage({ type: "image/jpeg", size: 10 * 1024 * 1024 })).toBeNull();
  });
  it("rejects non JPEG/PNG/WebP", () => {
    expect(validateImage({ type: "image/gif", size: 100 })).not.toBeNull();
    expect(validateImage({ type: "image/webp", size: 100 })).toBeNull();
  });
});

describe("username login", () => {
  it("preserves real email identities instead of replacing their domain", () => {
    expect(loginIdentity(" Owner@Example.com ")).toBe("owner@example.com");
    expect(loginIdentity("Ana")).toBe("ana@owner.memorias.local");
    expect(loginIdentity("owner@" )).toBeNull();
  });
  it("maps username to internal identity", () => {
    expect(usernameToEmail(" Ana ")).toBe("ana@owner.memorias.local");
    expect(usernameToEmail("a@b")).toBeNull();
  });
});
