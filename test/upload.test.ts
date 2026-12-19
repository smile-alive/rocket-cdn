import { mkdtempDisposableSync } from "node:fs";
import { readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";
import { upload } from "../src/upload.js";
import { put, type Options } from "../src/cloud.js";

vi.mock("../src/cloud.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/cloud.js")>()),
  put: vi.fn(async (o: Options, key: string) => o.bucket + "/" + key),
}));
const options: Options = {
  secretId: "test",
  secretKey: "test",
  ossType: "tc",
  bucket: "one",
  region: "test",
};
const bytes = Buffer.from([0, 255, 17]);
describe("上传队列和磁盘缓存", () => {
  it("按上传目标和路径隔离，复用相同字节及配置", async () => {
    using dir = mkdtempDisposableSync(path.join(tmpdir(), "rocket-cdn-"));
    const file = path.join(dir.path, "one.png");
    const send = (opts = options) => upload(dir.path, file, bytes, opts);
    vi.mocked(put).mockClear();
    const [first, second] = await Promise.all([send(), send()]);
    expect(first).toEqual(second);
    expect(first).toMatch(/^one\/tc:[a-f0-9]{32}\.png$/);
    await send();
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith(options, first.slice(4), bytes, {});
    await send({ ...options, bucket: "two" });
    expect(await send({ ...options, customPath: "/static/" })).toBe("one/static/one.png");
    await send({ ...options, overwrite: false });
    await send({ ...options, overwrite: false });
    expect(put).toHaveBeenCalledTimes(5);
  });
  it("失败可重试，同一对象先后写入不同内容时只复用最后一份", async () => {
    using dir = mkdtempDisposableSync(path.join(tmpdir(), "rocket-cdn-"));
    const send = (body = bytes) =>
      upload(dir.path, path.join(dir.path, "a.png"), body, { ...options, customPath: true });
    vi.mocked(put).mockClear().mockRejectedValueOnce(new Error("upload failed"));
    await expect(send()).rejects.toThrow("upload failed");
    await send();
    await send(Buffer.from("changed"));
    await send();
    expect(put).toHaveBeenCalledTimes(4);
    const directory = path.join(dir.path, ".cache/rocket-cdn");
    const [entry] = await readdir(directory);
    await writeFile(path.join(directory, entry), "{");
    await expect(send()).rejects.toThrow();
    expect(put).toHaveBeenCalledTimes(4);
  });
});
