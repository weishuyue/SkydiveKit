// Install an independent copy. Never run an editable checkout on sidebar startup.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const root = path.resolve(__dirname, "..");
if (process.platform !== "darwin")
  throw Error("The DSH launcher requires macOS.");
fs.accessSync(require("electron"), fs.constants.X_OK);
const base = path.join(os.homedir(), ".dsh", "local-plugins");
const name = "skydivekit-desktop";
const current = path.join(base, name);
fs.mkdirSync(base, { recursive: true });
const previous = fs.lstatSync(current, { throwIfNoEntry: false });
if (
  previous &&
  (!previous.isSymbolicLink() ||
    !/^skydivekit-desktop-[\w-]+$/.test(fs.readlinkSync(current)))
) {
  throw Error("An unmanaged runtime is already present.");
}
const dir = fs.mkdtempSync(current + "-");
const next = dir + ".link";
try {
  for (const item of [
    "app",
    "assets",
    "node_modules",
    "LICENSE",
    "package.json",
  ]) {
    fs.cpSync(path.join(root, item), path.join(dir, item), {
      recursive: true,
      verbatimSymlinks: true,
      mode: fs.constants.COPYFILE_FICLONE,
    });
  }
  fs.accessSync(
    path.join(
      dir,
      "node_modules/electron/dist/Electron.app/Contents/MacOS/Electron",
    ),
    fs.constants.X_OK,
  );
  fs.symlinkSync(path.basename(dir), next);
  fs.renameSync(next, current);
} catch (e) {
  fs.rmSync(next, { force: true });
  fs.rmSync(dir, { recursive: true, force: true });
  throw e;
}
console.log("Installed", dir);
