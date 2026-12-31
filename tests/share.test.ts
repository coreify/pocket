import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { encodeIdentity } from "../src/core/crypto";
import {
  assertRecipient,
  createBundle,
  createPassphrase,
  getShareId,
  needsPassphrase,
  openBundle,
  sealBundle
} from "../src/core/share";

const files = new Map([[".env", Buffer.from("API_KEY=topsecret")]]);
const bundle = createBundle("app", "laptop", "", files);

describe("shared files", () => {
  it("opens only with the right passphrase", async () => {
    const passphrase = createPassphrase();
    expect(passphrase).toMatch(/^[a-z0-9]{4}(-[a-z0-9]{4}){3}$/);
    const sealed = await sealBundle(bundle, { passphrase });
    expect(sealed).not.toContain("topsecret");
    expect(needsPassphrase(sealed)).toBe(true);
    expect(await openBundle(sealed, { passphrase })).toEqual(bundle);
    await expect(openBundle(sealed, { passphrase: "wrong" })).rejects.toThrow(
      /could not be opened/
    );
  });

  it("opens only for the chosen friend", async () => {
    const friend = encodeIdentity(randomBytes(32));
    const recipient = await getShareId(friend);
    expect(() => assertRecipient(recipient)).not.toThrow();
    expect(() => assertRecipient("age1nope")).toThrow(/sharing id/);
    const sealed = await sealBundle(bundle, { recipient });
    expect(needsPassphrase(sealed)).toBe(false);
    expect(await openBundle(sealed, { identity: friend })).toEqual(bundle);
    await expect(
      openBundle(sealed, { identity: encodeIdentity(randomBytes(32)) })
    ).rejects.toThrow(/could not be opened/);
  });

  it("refuses files that would write outside the project", async () => {
    const recipientIdentity = encodeIdentity(randomBytes(32));
    const recipient = await getShareId(recipientIdentity);
    const hostile = {
      ...bundle,
      files: [{ path: "../.env", content: "" }]
    };
    await expect(
      openBundle(await sealBundle(hostile, { recipient }), {
        identity: recipientIdentity
      })
    ).rejects.toThrow(/does not accept/);
    expect(() => needsPassphrase("hello")).toThrow(/not a file shared/);
  });
});
