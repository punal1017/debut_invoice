import { describe, it, expect } from "vitest";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { driveFileName, signJwt, multipartBody } from "../src/lib/drive";

describe("drive helpers", () => {
  it("names the file from reference + vendor, stripping unsafe characters", () => {
    expect(driveFileName("IT-2026-27-0001", "Acme/Cloud: Pvt?", "uploads/x.pdf")).toBe("IT-2026-27-0001 - Acme Cloud Pvt.pdf");
    expect(driveFileName(null, null, "uploads/x.png")).toBe("invoice.png");
  });
  it("signs a verifiable RS256 JWT", () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwt = signJwt({ iss: "a@b" }, privateKey.export({ type: "pkcs8", format: "pem" }).toString());
    const [h, b, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h!, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    expect(createVerify("RSA-SHA256").update(`${h}.${b}`).verify(publicKey, Buffer.from(s!, "base64url"))).toBe(true);
  });
  it("builds a multipart body with the file bytes intact", () => {
    const data = Buffer.from([0, 255, 10, 13, 7]);
    const body = multipartBody({ name: "n" }, "application/pdf", data, "BND");
    expect(body.includes(data)).toBe(true);
    expect(body.toString("latin1")).toContain('{"name":"n"}');
    expect(body.toString("latin1").endsWith("--BND--")).toBe(true);
  });
});
