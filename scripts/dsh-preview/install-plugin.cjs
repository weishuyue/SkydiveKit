// Resolve this zero-dependency plugin in a disposable desktop profile. An
// in-place pnpm add can also change unrelated plugins with stale lock entries.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { createRequire } = require("node:module");
const yaml = createRequire(path.resolve("desktop/package.json"))("js-yaml");

const name = "dsh-skydivekit";
const home = process.env.DSH_HOME;
const dir = path.join(home, "profiles", "desktop");
const [archive, cli] = process.argv.slice(2);
assert.match(archive, /^dsh-skydivekit-\d+\.\d+\.\d+\.tgz$/);
const local = "local-plugins/" + archive;
const moduleDir = "node_modules/" + name;
const target = path.join(dir, moduleDir);
fs.mkdirSync(path.join(home, "backups"), { recursive: true });
const backup = fs.mkdtempSync(path.join(home, "backups", "skydivekit-"));
const stage = fs.mkdtempSync(path.join(home, "skydivekit-stage-"));
const profile = path.join(stage, "profiles", "desktop");
const read = (file) => fs.readFileSync(file, "utf8");
const fileName = (rel) => path.join(dir, rel);
const json = (file) => JSON.parse(read(file));
const exists = (file) => fs.lstatSync(file, { throwIfNoEntry: false });
const changed = new Map();

function prepare(rel, update) {
  const file = fileName(rel);
  const stat = exists(file);
  if (stat && !stat.isFile()) throw Error("Unexpected profile file type");
  const old = stat ? read(file) : null;
  const text = update(old);
  if (text === old) return;
  const copy = path.join(backup, rel);
  fs.mkdirSync(path.dirname(copy), { recursive: true });
  if (stat) fs.copyFileSync(file, copy);
  changed.set(file, { old, text, mode: stat?.mode ?? 0o600 });
}

function mergeLock(old, rel) {
  const source = yaml.load(read(path.join(profile, rel)));
  if (!old) {
    if (
      Object.keys(json(fileName("package.json")).dependencies || {}).some(
        (k) => k !== name,
      )
    )
      throw Error(
        "Existing desktop profile has no lockfile. Repair it in DSH first.",
      );
    old = yaml.dump(source);
  }
  const lock = yaml.load(old);
  assert.equal(lock.lockfileVersion, "9.0");
  const previous = lock.importers["."]?.dependencies?.[name]?.version;
  const prior = lock.packages?.[name + "@" + previous];
  const key = name + "@file:../../" + local;
  const integrity =
    "sha512-" +
    createHash("sha512").update(fs.readFileSync(archive)).digest("base64");
  assert.equal(source.packages[key].resolution.integrity, integrity);
  for (const section of ["packages", "snapshots"]) {
    assert.deepEqual(Object.keys(source[section]), [key]);
    const records = (lock[section] ??= {});
    for (const id of Object.keys(records)) {
      if (id.startsWith(name + "@file:../../local-plugins/dsh-skydivekit-"))
        delete records[id];
    }
    records[key] = source[section][key];
  }
  const deps = (lock.importers["."].dependencies ??= {});
  deps[name] = {
    ...source.importers["."].dependencies[name],
    specifier: "file:" + path.join(home, local),
  };
  // Preserve pnpm's formatting and comments on upgrades when the only
  // differences are the filename, checksum and version of our own tarball.
  if (
    prior?.resolution?.integrity &&
    /^file:\.\.\/\.\.\/local-plugins\/dsh-skydivekit-\d+\.\d+\.\d+\.tgz$/.test(
      previous,
    )
  ) {
    const patched = old
      .replaceAll(path.basename(previous), archive)
      .replace(prior.resolution.integrity, integrity)
      .replace(
        "    version: " + prior.version + "\n",
        "    version: " + source.packages[key].version + "\n",
      );
    if (require("node:util").isDeepStrictEqual(yaml.load(patched), lock))
      return patched;
  }
  const result = yaml.dump(lock, {
    lineWidth: -1,
    noRefs: true,
    noCompatMode: true,
  });
  assert.deepEqual(yaml.load(result), lock);
  return result;
}

function replace(file, content, mode) {
  if (content === null) return fs.unlinkSync(file);
  const temp = path.join(stage, "next");
  fs.writeFileSync(temp, content, { mode, flag: "wx" });
  fs.renameSync(temp, file);
}

try {
  fs.mkdirSync(profile, { recursive: true });
  fs.mkdirSync(path.join(stage, "local-plugins"));
  fs.copyFileSync(archive, path.join(stage, local));
  for (const file of ["pnpm-workspace.yaml", "cordis.yml"]) {
    if (fs.existsSync(fileName(file)))
      fs.copyFileSync(fileName(file), path.join(profile, file));
  }
  fs.writeFileSync(
    path.join(profile, "package.json"),
    JSON.stringify({
      name: "dsh-profile-desktop",
      private: true,
      dependencies: {},
      dsh: {
        profile: {
          bundles: ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app"],
        },
      },
    }),
  );
  execFileSync(
    cli,
    [
      "plugin",
      "--profile",
      "desktop",
      "add",
      "--ignore-scripts",
      "--offline",
      path.join(stage, local),
    ],
    { env: { ...process.env, DSH_HOME: stage }, stdio: "inherit" },
  );
  const installed = path.join(profile, moduleDir);
  const pkg = json(path.join(installed, "package.json"));
  assert.equal(pkg.name, name);
  assert.equal(archive, name + "-" + pkg.version + ".tgz");
  assert.equal(pkg.dsh.bundle.patch, "./cordis.patch.yml");
  assert.deepEqual(pkg.dependencies ?? {}, {});
  if (
    !exists(installed).isDirectory() ||
    (exists(target) && !exists(target).isDirectory())
  )
    throw Error("Expected the hoisted DSH desktop profile.");
  prepare("package.json", (old) => {
    const current = JSON.parse(old);
    const deps = (current.dependencies ??= {});
    if (
      deps[name] &&
      !deps[name].startsWith(
        "file:" + path.join(home, "local-plugins/dsh-skydivekit-"),
      )
    )
      throw Error(
        "Remove the other SkydiveKit installation in DSH before continuing.",
      );
    deps[name] = "file:" + path.join(home, local);
    const bundles = current.dsh.profile.bundles;
    if (!bundles.includes(name)) bundles.push(name);
    return JSON.stringify(current, null, 2) + "\n";
  });
  for (const rel of ["pnpm-lock.yaml", "node_modules/.pnpm/lock.yaml"]) {
    if (rel.startsWith("node_modules/") && !exists(fileName(rel))) continue;
    prepare(rel, (old) => mergeLock(old, rel));
  }
  const saved = path.join(backup, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const applied = [];
  let swapped = false;
  try {
    for (const [file, { old }] of changed) {
      if ((exists(file) ? read(file) : null) !== old)
        throw Error("DSH profile changed during installation.");
    }
    if (exists(target)) fs.renameSync(target, saved);
    fs.renameSync(installed, target);
    swapped = true;
    for (const [file, item] of changed) {
      replace(file, item.text, item.mode);
      applied.push([file, item]);
    }
    if (
      !execFileSync(
        cli,
        ["plugin", "--profile", "desktop", "list", "--depth", "0"],
        { encoding: "utf8" },
      ).includes(name + "@" + pkg.version)
    )
      throw Error("DSH could not verify the installed package.");
  } catch (error) {
    for (const [file, item] of applied.reverse())
      replace(file, item.old, item.mode);
    if (swapped) fs.renameSync(target, installed);
    if (exists(saved)) fs.renameSync(saved, target);
    throw error;
  }
  console.log("SkydiveKit", pkg.version, "已安装。原插件配置备份在", backup);
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
