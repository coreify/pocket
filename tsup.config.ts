import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    cli: "src/cli/index.ts"
  },
  format: ["esm"],
  dts: false,
  sourcemap: false,
  splitting: false,
  target: "node22",
  treeshake: true,
  minify: "terser",
  clean: true
});
