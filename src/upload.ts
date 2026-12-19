import { hash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { cdnBase, put, type Options } from "./cloud.js";

const imageTypes = new Set(["jpg", "jpeg", "png", "gif", "webp", "svg"]);
const pending = new Map<string, { signature: string; result: Promise<string> }>();

function fingerprint(...parts: unknown[]) {
  return hash("sha256", JSON.stringify(parts));
}

export async function upload(root: string, file: string, bytes: Buffer, options: Options) {
  const key = objectKey(root, file, bytes, options);
  const headers = Object.fromEntries(
    Object.entries(options.headers ?? {}).filter(([, value]) => typeof value !== "function"),
  );
  const { bucket, region, ossType, secretId, secretKey, domain } = options;

  // 同一目标的不同内容必须串行写入。只有内容和请求配置都一致，才能共享上传结果。
  const target = fingerprint(ossType, bucket, region, key);
  const cacheFile = path.join(root, ".cache", "rocket-cdn", `${target}.json`);
  const content = hash("sha256", bytes);
  const signature = fingerprint(content, secretId, secretKey, domain && cdnBase(domain), headers);

  const reuse = options.overwrite !== false;
  const previous = pending.get(cacheFile);
  if (reuse && previous?.signature === signature) return previous.result;

  const send = () => put(options, key, bytes, headers);
  const run = () => uploadWithCache(cacheFile, signature, reuse, send);
  const result = previous ? previous.result.then(run, run) : run();
  pending.set(cacheFile, { signature, result });

  try {
    return await result;
  } finally {
    if (pending.get(cacheFile)?.result === result) pending.delete(cacheFile);
  }
}

function objectKey(root: string, file: string, bytes: Buffer, { customPath, ossType }: Options) {
  const extension = path.extname(file).toLowerCase().slice(1);
  if (!imageTypes.has(extension)) throw new Error(`暂不支持此文件格式: ${extension}`);
  if (!customPath) return `${ossType}:${hash("md5", bytes)}.${extension}`;

  let key = path.relative(root, file).split(path.sep).join("/");
  if (typeof customPath === "string") {
    const folder = customPath.replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
    key = folder ? `${folder}/${path.basename(file)}` : path.basename(file);
  }
  if (
    path.isAbsolute(key) ||
    key.split("/").some((part) => !part || part === "." || part === "..")
  ) {
    throw new Error(`对象路径必须位于目标目录内: ${key}`);
  }
  return key;
}

async function uploadWithCache(
  file: string,
  signature: string,
  reuse: boolean,
  send: () => Promise<string>,
) {
  if (reuse) {
    const cached = await readCache(file, signature);
    if (cached !== undefined) return cached;
  }

  // 远端写入和本地落盘不能同步提交，先作废旧记录，失败后才能安全重试。
  await mkdir(path.dirname(file), { recursive: true });
  await rm(file, { force: true });
  const url = await send();
  const temp = `${file}.${randomUUID()}`;
  try {
    await writeFile(temp, JSON.stringify({ signature, url }), { mode: 0o600 });
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
  return url;
}

async function readCache(file: string, signature: string): Promise<string | undefined> {
  let content: string;
  try {
    content = await readFile(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
  const record = JSON.parse(content);
  if (typeof record?.url !== "string" || typeof record.signature !== "string") {
    throw new Error(`无效缓存: ${file}`);
  }
  if (record.signature === signature) return record.url;
}
