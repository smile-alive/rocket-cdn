import { defineConfig } from "vite-plus";

export default defineConfig({
  lint: { options: { typeAware: true, typeCheck: true } },
  pack: {
    entry: ["src/index.cts"],
    format: "cjs",
    target: "node24",
    dts: false,
    fixedExtension: true,
  },
});
