const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { mkdtempDisposableSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const { mock, test } = require("node:test");

test("Webpack 5 从包入口加载二进制 loader 并执行打包结果", async () => {
  const project = mkdtempDisposableSync(path.join(tmpdir(), "rocket-webpack-"));
  const loader = require.resolve(process.argv[2] || "..");
  const consumerRequire = createRequire(loader);
  const webpack = consumerRequire("webpack");
  const COS = consumerRequire("cos-nodejs-sdk-v5");
  assert.equal(typeof consumerRequire(loader), "function");
  assert.equal(consumerRequire(loader).raw, true);
  const bytes = Buffer.from([0xff, 0, 0x80, 0x47]);
  const hash = createHash("md5").update(bytes).digest("hex");
  const calls = [];
  const spy = mock.method(COS.prototype, "putObject", async (params) => {
    calls.push(params);
    if (calls.length === 1) throw new Error("mock upload failure");
    return { Location: "cloud.example/test" };
  });
  try {
    writeFileSync(path.join(project.path, "pic.png"), bytes);
    const compiler = webpack({
      mode: "development",
      target: "node",
      context: project.path,
      entry: "./pic.png",
      output: {
        path: path.join(project.path, "out"),
        filename: "bundle.cjs",
        library: { type: "commonjs2" },
      },
      module: {
        rules: [
          {
            test: /\.png$/,
            type: "javascript/auto",
            use: [
              {
                loader,
                options: {
                  ossType: "tc",
                  secretId: "test",
                  secretKey: "test",
                  bucket: "test",
                  region: "ap-beijing",
                  domain: "https://cdn.example",
                },
              },
            ],
          },
        ],
      },
    });
    try {
      const run = () =>
        new Promise((resolve, reject) =>
          compiler.run((error, result) => (error ? reject(error) : resolve(result))),
        );
      const failure = await run();
      assert.equal(failure.hasErrors(), true);
      assert.match(failure.toString({ all: false, errors: true }), /mock upload failure/);
      const stats = await run();
      assert.equal(stats.hasErrors(), false, stats.toString({ all: false, errors: true }));
      assert.equal(
        require(path.join(project.path, "out/bundle.cjs")),
        "https://cdn.example/tc:" + hash + ".png",
      );
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[0].Body, bytes);
      assert.equal(calls[0].Key, "tc:" + hash + ".png");
    } finally {
      await new Promise((resolve, reject) =>
        compiler.close((error) => (error ? reject(error) : resolve())),
      );
    }
  } finally {
    spy.mock.restore();
    project.remove();
  }
});
