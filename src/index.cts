import type { LoaderContext } from "webpack";
import schema from "./schema.json";
import type { Options } from "./cloud.js";
import { upload } from "./upload.js";

type Context = LoaderContext<Options>;
type OptionSchema = Parameters<Context["getOptions"]>[0];

async function rocketCdn(this: Context, bytes: Buffer) {
  // Webpack 的模块缓存无法判断远端是否需要重新上传。
  this.cacheable(false);
  const options = this.getOptions(schema as OptionSchema);
  const url = await upload(this.rootContext, this.resourcePath, bytes, options);

  return `module.exports = ${JSON.stringify(url)};`;
}

export = Object.assign(rocketCdn, { raw: true });
