import { describe, expect, it } from "vitest";
import { createTokenService, MAX_TOKEN_LENGTH } from "../security/tokens";
import { OTHER_SECRET, SECRET } from "./helpers/fixtures";

const NOW = 1_700_000_000_000;
const clock =
  (t = NOW) =>
  () =>
    t;

function service(secrets = [SECRET], now = clock()) {
  return createTokenService({ secrets, now });
}

const join = { typ: "join", rid: "room-1", lv: 1, exp: NOW + 60_000 } as const;

describe("capability tokens — the secure link", () => {
  it("round-trips each token type", () => {
    const t = service();
    expect(t.verify(t.sign(join), "join")).toEqual({ ok: true, value: join });
    const host = {
      typ: "host",
      rid: "room-1",
      hid: "u1",
      exp: NOW + 1,
    } as const;
    expect(t.verify(t.sign(host), "host")).toEqual({ ok: true, value: host });
    const viewer = {
      typ: "viewer",
      rid: "room-1",
      vid: "v_1",
      nm: "Ana",
      exp: NOW + 1,
    } as const;
    expect(t.verifyAny(t.sign(viewer))).toEqual({ ok: true, value: viewer });
  });

  it("a join link can never be used as host rights (type confusion)", () => {
    const t = service();
    const r = t.verify(t.sign(join), "host");
    expect(r.ok ? "ok" : r.error.code).toBe("INVALID_TOKEN");
  });

  it("rejects tampered claims (e.g. swapping the room or the type)", () => {
    const t = service();
    const [body, sig] = t.sign(join).split(".");
    const claims = JSON.parse(Buffer.from(body!, "base64url").toString());
    for (const patch of [
      { rid: "room-2" },
      { typ: "host", hid: "attacker" },
      { exp: NOW * 2 },
    ]) {
      const forged = Buffer.from(
        JSON.stringify({ ...claims, ...patch }),
      ).toString("base64url");
      const r = t.verifyAny(`${forged}.${sig}`);
      expect(r.ok ? "ok" : r.error.code).toBe("INVALID_TOKEN");
    }
  });

  it("rejects tokens signed with an unknown secret", () => {
    const attacker = service([OTHER_SECRET]);
    const r = service().verifyAny(attacker.sign(join));
    expect(r.ok ? "ok" : r.error.code).toBe("INVALID_TOKEN");
  });

  it("expires", () => {
    const token = service().sign(join);
    expect(
      service([SECRET], clock(join.exp - 1)).verify(token, "join").ok,
    ).toBe(true);
    const late = service([SECRET], clock(join.exp)).verify(token, "join");
    expect(late.ok ? "ok" : late.error.code).toBe("TOKEN_EXPIRED");
  });

  it("supports key rotation: new secret signs, old one still verifies", () => {
    const oldToken = service([SECRET]).sign(join);
    const rotated = service([OTHER_SECRET, SECRET]);
    expect(rotated.verify(oldToken, "join").ok).toBe(true);
    expect(service([OTHER_SECRET]).verify(rotated.sign(join), "join").ok).toBe(
      true,
    );
  });

  it.each([
    undefined,
    42,
    "",
    "no-dot",
    "a.b.c",
    ".sig",
    "x".repeat(MAX_TOKEN_LENGTH + 1),
    `${Buffer.from("not json").toString("base64url")}.abc`,
    `${Buffer.from("null").toString("base64url")}.abc`,
  ])("rejects malformed token %#", (token) => {
    const r = service().verifyAny(token);
    expect(r.ok ? "ok" : r.error.code).toBe("INVALID_TOKEN");
  });

  it("refuses weak or missing secrets", () => {
    expect(() => createTokenService({ secrets: [] })).toThrow();
    expect(() => createTokenService({ secrets: ["short"] })).toThrow();
  });
});
