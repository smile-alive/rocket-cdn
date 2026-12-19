import OSS from "ali-oss";
import COS from "cos-nodejs-sdk-v5";
import qiniu from "qiniu";

export interface Options {
  ossType: "tc" | "ali" | "qiniu";
  secretId: string;
  secretKey: string;
  bucket: string;
  region: string;
  domain?: string;
  customPath?: boolean | string;
  overwrite?: boolean;
  headers?: Record<string, unknown>;
}

export function cdnBase(domain: string) {
  const url = new URL(domain);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  ) {
    throw new Error("domain 必须是无凭据、查询参数或片段的 HTTP(S) 地址");
  }
  return url.href.replace(/\/+$/, "");
}

type Upload = {
  options: Options;
  key: string;
  bytes: Buffer;
  headers: Record<string, unknown>;
};

function customUrl({ domain, customPath }: Options, key: string) {
  if (!domain) return;

  // 保留默认对象名的服务前缀，避免改变已发布 URL 中的冒号。
  const encoded = key.split("/").map(encodeURIComponent).join("/");
  const path = customPath ? encoded : encoded.replace(/^([a-z]+)%3A/, "$1:");
  return `${cdnBase(domain)}/${path}`;
}

export async function put(
  options: Options,
  key: string,
  bytes: Buffer,
  headers: Record<string, unknown>,
) {
  const url = customUrl(options, key);
  const request = { options, key, bytes, headers };

  switch (options.ossType) {
    case "tc":
      return putToCos(request, url);
    case "ali":
      return putToOss(request, url);
    case "qiniu":
      if (!url) throw new Error("七牛必须设置 domain");
      await putToKodo(request);
      return url;
  }
}

async function putToCos({ options, key, bytes, headers }: Upload, url?: string) {
  const { secretId, secretKey, bucket, region } = options;
  const client = new COS({ SecretId: secretId, SecretKey: secretKey });
  const { Location } = await client.putObject({
    ACL: "public-read",
    ...headers,
    Bucket: bucket,
    Region: region,
    Key: key,
    Body: bytes,
    ContentLength: bytes.length,
  });
  if (url) return url;
  return Location.startsWith("https://") ? Location : `https://${Location}`;
}

async function putToOss({ options, key, bytes, headers }: Upload, url?: string) {
  const { secretId, secretKey, bucket, region } = options;
  const client = new OSS({
    bucket,
    region,
    accessKeyId: secretId,
    accessKeySecret: secretKey,
    secure: true,
  });
  const result = await client.put(key, bytes, {
    ...headers,
    headers: {
      "x-oss-forbid-overwrite": false,
      "x-oss-object-acl": "public-read",
      ...(headers.headers as OSS.PutObjectOptions["headers"]),
    },
  });
  return url ?? result.url;
}

async function putToKodo({ options, key, bytes, headers }: Upload) {
  const { secretId, secretKey, bucket, region } = options;
  const zone = qiniu.zone[region as keyof typeof qiniu.zone];
  if (!(zone instanceof qiniu.conf.Zone)) throw new Error(`未知的七牛 region: ${region}`);

  const mac = new qiniu.auth.digest.Mac(secretId, secretKey);
  const policy = new qiniu.rs.PutPolicy({ ...headers, scope: `${bucket}:${key}` });
  const config = new qiniu.conf.Config({ zone, useHttpsDomain: true });
  const client = new qiniu.form_up.FormUploader(config);
  const response = await client.put(
    policy.uploadToken(mac),
    key,
    bytes,
    new qiniu.form_up.PutExtra(),
  );
  if (response.ok()) return;

  const data: unknown = response.data;
  const detail = data && typeof data === "object" && "error" in data ? data.error : data;
  throw new Error(`七牛上传失败 HTTP ${response.resp.statusCode}: ${String(detail)}`);
}
