import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const source = "apps/site/favicon.svg";
const icon = readFileSync(source, "utf8");
const tile = icon.match(/<rect\b[^>]*fill="(#[0-9a-f]{6})"[^>]*\/>/i);
if (!tile || !icon.includes('viewBox="0 0 32 32"'))
  throw new Error("Expected a 32-unit One icon with a solid tile");
const color = tile[1]!;
const mark = icon.replace(tile[0], "");
const foreground = mark.replace('viewBox="0 0 32 32"', 'viewBox="-12.8 -12.8 57.6 57.6"');
const round = icon.replace(tile[0], `<circle cx="16" cy="16" r="16" fill="${color}"/>`);
const res = "apps/mobile/android/app/src/main/res";

function render(svg: string, size: number, path: string, opaque = false) {
  const background = opaque ? ["--background-color", color] : [];
  execFileSync(
    "rsvg-convert",
    ["-w", String(size), "-h", String(size), ...background, "-o", path],
    { input: svg },
  );
}

const temp = mkdtempSync(join(tmpdir(), "one-icons-"));
try {
  const png = join(temp, "One.png");
  const output = join(temp, "icons");
  render(icon, 1024, png);
  execFileSync("node_modules/.bin/tauri", ["icon", png, "-o", output]);
  for (const entry of readdirSync(output, { withFileTypes: true })) {
    if (entry.isFile())
      copyFileSync(join(output, entry.name), join("apps/desktop/src-tauri/icons", entry.name));
  }
  copyFileSync(source, "apps/desktop/public/favicon.svg");
  render(mark, 180, "apps/site/apple-touch-icon.png", true);
  render(mark, 1024, "apps/mobile/ios/One/Assets.xcassets/AppIcon.appiconset/AppIcon.png", true);
  for (const [density, scale] of Object.entries({
    mdpi: 1,
    hdpi: 1.5,
    xhdpi: 2,
    xxhdpi: 3,
    xxxhdpi: 4,
  })) {
    const base = `${res}/mipmap-${density}/ic_launcher`;
    render(icon, 48 * scale, `${base}.png`);
    render(round, 48 * scale, `${base}_round.png`);
    render(foreground, 108 * scale, `${base}_foreground.png`);
  }
  copyFileSync(
    `${res}/mipmap-anydpi-v26/ic_launcher.xml`,
    `${res}/mipmap-anydpi-v26/ic_launcher_round.xml`,
  );
  writeFileSync(
    `${res}/values/ic_launcher_background.xml`,
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <color name="ic_launcher_background">${color}</color>
</resources>
`,
  );
} finally {
  rmSync(temp, { recursive: true, force: true });
}
