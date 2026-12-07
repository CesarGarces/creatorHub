import { describe, expect, it } from "vitest";
import { PARTICIPANT_NAME_LIMITS } from "../shared/constants";
import { validateParticipantName } from "../shared/participant-name";

describe("participant name", () => {
  it("accepts and normalizes a normal name", () => {
    expect(validateParticipantName("  Ana   María ")).toEqual({
      ok: true,
      value: "Ana María",
    });
  });

  it("folds full-width look-alikes (NFKC)", () => {
    expect(validateParticipantName("Ｐｅｐｅ")).toEqual({
      ok: true,
      value: "Pepe",
    });
  });

  it.each([
    undefined,
    null,
    3,
    "",
    "   ",
    "\u200b\u200b",
    "\u202e\u202d",
    "\u0007",
  ])("rejects empty / invisible name %j", (input) => {
    expect(validateParticipantName(input)).toMatchObject({
      ok: false,
      code: "INVALID_NAME",
    });
  });

  it("limits the length in characters", () => {
    const max = PARTICIPANT_NAME_LIMITS.MAX_LENGTH;
    expect(validateParticipantName("🙂".repeat(max)).ok).toBe(true);
    expect(validateParticipantName("a".repeat(max + 1))).toMatchObject({
      ok: false,
      code: "INVALID_NAME",
    });
    expect(validateParticipantName("a".repeat(10_000))).toMatchObject({
      ok: false,
    });
  });

  it("prevents impersonating the host or staff (any case / width)", () => {
    const reserved = ["Ibai"];
    for (const name of [
      "ibai",
      "IBAI",
      "Ｉｂａｉ",
      " Ibai\u200b",
      "Admin",
      "HOST",
    ]) {
      expect(validateParticipantName(name, { reserved })).toMatchObject({
        ok: false,
        code: "NAME_RESERVED",
      });
    }
    expect(validateParticipantName("Ibai fan", { reserved }).ok).toBe(true);
  });

  it("strips bidi overrides used to fake names", () => {
    // "evil" + RIGHT-TO-LEFT OVERRIDE + "iabI" renders as "evilIbai".
    expect(validateParticipantName("evil\u202eiabI")).toEqual({
      ok: true,
      value: "eviliabI",
    });
  });
});
