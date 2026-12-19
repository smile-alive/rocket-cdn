import qiniu from "qiniu";
import OSS from "ali-oss";
import COS from "cos-nodejs-sdk-v5";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { put, type Options } from "../src/cloud.js";

const base: Options = {
  secretId: "ak",
  secretKey: "sk",
  bucket: "test",
  region: "Zone_z0",
  ossType: "qiniu",
  domain: "https://cdn.example/test/",
};
const key = "a 图/#one%.png";
const url = "https://cdn.example/test/a%20%E5%9B%BE/%23one%25.png";
const bytes = Buffer.from([0xff, 0x47]);
afterEach(() => vi.restoreAllMocks());
it("七牛上传 Buffer，保留非 JSON 错误文本", async () => {
  const request = vi.spyOn(qiniu.form_up.FormUploader.prototype, "put");
  request.mockImplementation(async () =>
    Object.assign(Object.create(qiniu.httpc.ResponseWrapper.prototype), {
      data: "upstream unavailable",
      resp: { statusCode: 503 },
    }),
  );
  await expect(put(base, key, bytes, {})).rejects.toThrow(/503.*upstream unavailable/);
  request.mockImplementation(async () =>
    Object.assign(Object.create(qiniu.httpc.ResponseWrapper.prototype), {
      data: { key },
      resp: { statusCode: 200 },
    }),
  );
  await expect(put(base, key, bytes, {})).resolves.toBe(url);
  expect(request.mock.calls[0][2]).toBe(bytes);
});
it("腾讯使用配置的 ACL，上传目标和字节来自 loader", async () => {
  const request = vi.spyOn(COS.prototype, "putObject").mockResolvedValue({
    Location: "cloud.example/object",
    statusCode: 200,
    headers: {},
    ETag: "",
  } as COS.PutObjectResult);
  await expect(
    put({ ...base, ossType: "tc" }, key, bytes, { ACL: "private", Key: "wrong" }),
  ).resolves.toBe(url);
  expect(request).toHaveBeenCalledWith(
    expect.objectContaining({ Key: key, ACL: "private", Body: bytes, ContentLength: 2 }),
  );
});
it("阿里保留用户设置的访问权限和 SDK 返回地址", async () => {
  const request = vi.spyOn(OSS.prototype, "put").mockResolvedValue({
    name: key,
    url: "https://cloud.example/object",
    res: {},
  } as OSS.PutObjectResult);
  await expect(
    put({ ...base, ossType: "ali", region: "oss-cn-beijing", domain: undefined }, key, bytes, {
      headers: { "x-oss-object-acl": "private" },
    }),
  ).resolves.toBe("https://cloud.example/object");
  expect(request).toHaveBeenCalledWith(key, bytes, {
    headers: { "x-oss-forbid-overwrite": false, "x-oss-object-acl": "private" },
  });
});
