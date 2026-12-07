const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");
const path = require("path");
const fs = require("fs");
const { withUniwindConfig } = require("uniwind/metro");

const workspaceRoot = path.resolve(__dirname, "../..");
const rustraRoot = path.resolve(workspaceRoot, "../../unikit/rustra/packages/rustra");
const generatedRoot = path.resolve(workspaceRoot, "packages/core-client/generated");
const uniwindRoot = path.dirname(require.resolve("uniwind/package.json"));

const contains = (root, file) => {
  const relative = path.relative(root, file);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

const defaultConfig = getDefaultConfig(__dirname);

const config = mergeConfig(defaultConfig, {
  watchFolders: [workspaceRoot, rustraRoot],
  resolver: {
    sourceExts: [...defaultConfig.resolver.sourceExts, "mjs"],
    nodeModulesPaths: [
      path.resolve(__dirname, "node_modules"),
      path.resolve(workspaceRoot, "node_modules"),
    ],
    blockList: [
      /[/\\]android[/\\]build[/\\]/,
      /[/\\]ios[/\\](Pods|build)[/\\]/,
      /[/\\]target[/\\]/,
      /[/\\]\.gradle[/\\]/,
      /[/\\]\.cxx[/\\]/,
    ],
    resolveRequest(context, name, platform) {
      const origin = context.originModulePath;
      if (name.startsWith("@/") && contains(uniwindRoot, origin)) {
        return context.resolveRequest(
          context,
          path.join(uniwindRoot, "src", name.slice(2)),
          platform,
        );
      }
      if (contains(generatedRoot, origin) && name.startsWith(".") && name.endsWith(".js")) {
        const tsCandidate = `${name.slice(0, -3)}.ts`;
        if (fs.existsSync(path.resolve(path.dirname(origin), tsCandidate))) {
          return context.resolveRequest(context, tsCandidate, platform);
        }
      }
      return context.resolveRequest(context, name, platform);
    },
  },
});

const uniwindConfig = withUniwindConfig(config, {
  cssEntryFile: "./global.css",
  dtsFile: "./uniwind-types.d.ts",
});

if (!uniwindConfig.resolver.sourceExts.includes("mjs")) {
  uniwindConfig.resolver.sourceExts.push("mjs");
}

module.exports = uniwindConfig;
