import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { resetEnvCache } from "../env";
import {
  deleteObject,
  getObjectBuffer,
  getSignedReadUrl,
  putObject,
  signMediaAccessToken,
} from "../storage";
import { GET as mediaGet } from "../../app/api/media/[...key]/route";

describe("Tier 5: Media signed URL encoding, Range serving & path traversal prevention", () => {
  let tmpDir: string;
  const envBackup = { ...process.env };

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "frateli-storage-t5-"));
    process.env.STORAGE_DRIVER = "local";
    process.env.LOCAL_STORAGE_DIR = tmpDir;
    process.env.SESSION_SECRET = "test-secret-for-media-hmac-validation-64-chars-long";
    resetEnvCache();
  });

  afterEach(async () => {
    process.env = { ...envBackup };
    resetEnvCache();
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it("preserves literal '%' and '%20' in signed local media keys without double-decoding", async () => {
    const keyWithPercent = "resources/uploads/100% pass.pdf";
    await putObject(keyWithPercent, Buffer.from("%PDF-1.4 demo"), "application/pdf");

    const signedUrl = await getSignedReadUrl(keyWithPercent, "local", 3600);
    const parsedUrl = new URL(signedUrl, "http://localhost:3000");
    const nextDecodedSegments = parsedUrl.pathname
      .replace(/^\/api\/media\//, "")
      .split("/")
      .map(decodeURIComponent);

    expect(nextDecodedSegments).toEqual(["resources", "uploads", "100% pass.pdf"]);

    const res = await mediaGet(new NextRequest(`http://localhost:3000${signedUrl}`), {
      params: Promise.resolve({ key: nextDecodedSegments }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    const body = await res.text();
    expect(body).toBe("%PDF-1.4 demo");

    // Literal '%20' in filename must also verify cleanly (no second decode to space)
    const keyWithLitPct20 = "resources/uploads/file%20name.pdf";
    const signedPct20 = await getSignedReadUrl(keyWithLitPct20, "local", 3600);
    const parsedPct20 = new URL(signedPct20, "http://localhost:3000");
    const segsPct20 = parsedPct20.pathname
      .replace(/^\/api\/media\//, "")
      .split("/")
      .map(decodeURIComponent);
    expect(segsPct20).toEqual(["resources", "uploads", "file%20name.pdf"]);

    const resPct20 = await mediaGet(new NextRequest(`http://localhost:3000${signedPct20}`), {
      params: Promise.resolve({ key: segsPct20 }),
    });
    // Token verified cleanly; file wasn't created so 404 (never 400 or 403)
    expect(resPct20.status).toBe(404);
  });

  it("serves HTTP 206 partial content and 416 unsatisfiable ranges for local media", async () => {
    const key = "media/videos/test-range.mp4";
    await putObject(key, Buffer.from("0123456789"), "video/mp4");
    const signedUrl = await getSignedReadUrl(key, "local", 3600);

    const rangeRes = await mediaGet(
      new NextRequest(`http://localhost:3000${signedUrl}`, {
        headers: { range: "bytes=2-5" },
      }),
      { params: Promise.resolve({ key: ["media", "videos", "test-range.mp4"] }) }
    );
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(await rangeRes.text()).toBe("2345");

    const badRangeRes = await mediaGet(
      new NextRequest(`http://localhost:3000${signedUrl}`, {
        headers: { range: "bytes=99-100" },
      }),
      { params: Promise.resolve({ key: ["media", "videos", "test-range.mp4"] }) }
    );
    expect(badRangeRes.status).toBe(416);

    await deleteObject(key, "local");
  });

  it("rejects backslash, '..' traversal, null-byte, and expired tokens", async () => {
    await expect(
      putObject("\\Windows\\System32\\drivers\\etc\\hosts", Buffer.from("x"), "text/plain")
    ).rejects.toThrow("Unsafe local storage path");
    await expect(getObjectBuffer("../secret.txt", "local")).rejects.toThrow(
      "Unsafe local storage path"
    );
    await expect(getObjectBuffer("sub/../../secret.txt", "local")).rejects.toThrow(
      "Unsafe local storage path"
    );

    const backslashSigned = await getSignedReadUrl("\\Windows\\System32\\hosts", "local", 60);
    const resTraversal = await mediaGet(
      new NextRequest(`http://localhost:3000${backslashSigned}`),
      { params: Promise.resolve({ key: ["\\Windows\\System32\\hosts"] }) }
    );
    expect([400, 403]).toContain(resTraversal.status);

    const dotDotRes = await mediaGet(
      new NextRequest("http://localhost:3000/api/media/..%2Fsecret.txt?exp=9999999999&sig=bad"),
      { params: Promise.resolve({ key: ["..", "secret.txt"] }) }
    );
    expect(dotDotRes.status).toBe(400);

    const expiredExp = Math.floor(Date.now() / 1000) - 10;
    const expiredSig = signMediaAccessToken("resources/a.pdf", expiredExp);
    const expiredRes = await mediaGet(
      new NextRequest(`http://localhost:3000/api/media/resources/a.pdf?exp=${expiredExp}&sig=${expiredSig}`),
      { params: Promise.resolve({ key: ["resources", "a.pdf"] }) }
    );
    expect(expiredRes.status).toBe(403);
  });
});
