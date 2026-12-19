# rocket-cdn

Webpack 5 loader。构建时将 JPG、JPEG、PNG、GIF、WebP 和 SVG 上传到腾讯 COS、阿里 OSS 或七牛 Kodo。业务模块导入图片时得到 URL 字符串。运行环境为 Node.js 24.11 及以上的 24.x，或 Node.js 26 及以上。

```sh
pnpm add -D rocket-cdn webpack@5
```

```js
// webpack.config.cjs
module.exports = {
  module: {
    rules: [
      {
        test: /\.(png|jpe?g|gif|webp|svg)$/i,
        type: "javascript/auto",
        use: [
          {
            loader: "rocket-cdn",
            options: {
              ossType: "tc",
              bucket: "images-1234567890",
              region: "ap-beijing",
              secretId: process.env.COS_SECRET_ID,
              secretKey: process.env.COS_SECRET_KEY,
              domain: "https://cdn.example.com",
            },
          },
        ],
      },
    ],
  },
};
```

```js
const logoUrl = require("./images/logo.png");
```

在 Taro 等自带图片处理规则的框架里，先将匹配的图片移出原规则，避免同一文件又由 asset modules 或 url-loader 处理。

## 配置

| 参数                | 用法                                                                                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ossType             | 必填。腾讯为 `tc`，阿里为 `ali`，七牛为 `qiniu`。                                                                                                                         |
| secretId、secretKey | 必填。使用目标服务的访问密钥，从构建环境读取。                                                                                                                            |
| bucket、region      | 必填。指定桶名和地域。腾讯示例为 `ap-beijing`，阿里为 `oss-cn-beijing`，七牛为 `Zone_z0`。                                                                                |
| domain              | 自定义 HTTP(S) 域名，可带路径前缀。七牛必填。省略时腾讯和阿里使用 SDK 返回的地址。                                                                                        |
| customPath          | 默认 `false`，对象名为 `服务:MD5.扩展名`，例如 `tc:acbd18db4cc2f85cedef654fccc4a4d8.png`。设为 `true` 时保留相对 Webpack 项目根目录的路径，字符串则用指定目录加原文件名。 |
| overwrite           | 默认 `true`，复用成功上传的缓存。设为 `false` 时每次处理都上传，并更新记录。                                                                                              |
| headers             | 传给云 SDK 的上传选项，忽略顶层函数属性。腾讯直接传 putObject 参数，阿里传 put 的第三个参数，七牛传 PutPolicy 选项。                                                      |

腾讯和阿里沿用公开读的默认配置。腾讯可用 `headers: { ACL: "private" }`，阿里可用 `headers: { headers: { "x-oss-object-acl": "private" } }`。使用私有对象时，访问端需要有相应权限。七牛的访问权限由桶控制。

## 缓存

上传和计算摘要使用 Webpack 传入的同一份二进制内容。缓存放在项目根目录的 `.cache/rocket-cdn/`，按服务、桶、地域和对象路径隔离。内容、凭据、域名或上传选项变化时重新上传。每个对象独立保存一条记录。旧版日志没有完整的目标信息，升级后第一次构建会重新上传。

同一进程内，对相同对象的写入依次执行。多个构建进程或其他工具同时改写同一远端对象时，本地缓存不能确认远端最近一次写入。需要强制刷新时设为 `overwrite: false`。缓存不可读、损坏或无法写入时，Webpack 会报告错误。移除损坏记录或修复目录权限后重新构建。

## 开发

使用 Node.js 26 和 pnpm 12.30.1。项目内的 Vite+ 提供格式检查、lint、Vitest 和 tsdown 打包。

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm build
pnpm test:webpack
```

Webpack 消费测试使用构建后的 CommonJS 包入口，将 SDK 上传调用替换为本地测试函数。
