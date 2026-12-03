const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const installSh = path.join(root, "scripts", "install.sh");
const installPs1 = path.join(root, "scripts", "install.ps1");

function createSampleVistillZip(tmpRoot) {
  const pkgDir = path.join(tmpRoot, "sample-pkg");
  fs.mkdirSync(pkgDir, { recursive: true });
  fs.writeFileSync(
    path.join(pkgDir, "manifest.json"),
    JSON.stringify({ manifest_version: 3, name: "Vistill", version: "2.0.0" }, null, 2),
  );
  fs.writeFileSync(path.join(pkgDir, "background.js"), "// Vistill sample\n");
  const zipPath = path.join(tmpRoot, "vistill-sample.zip");
  execFileSync("zip", ["-q", zipPath, "manifest.json", "background.js"], {
    cwd: pkgDir,
  });
  return zipPath;
}

test("install.sh passes bash syntax check and installs/updates cleanly from a Vistill ZIP", () => {
  execFileSync("bash", ["-n", installSh], { stdio: "pipe" });
  assert.match(fs.readFileSync(installSh, "utf8"), /REPO="Seal-CJH\/vistill"/);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vistill-install-test-"));
  try {
    const zipPath = createSampleVistillZip(tmpRoot);
    const targetDir = path.join(tmpRoot, "vistill");
    const firstOut = execFileSync("bash", [installSh, targetDir], {
      env: {
        ...process.env,
        VISTILL_ZIP: zipPath,
        VISTILL_NO_OPEN: "1",
      },
      encoding: "utf8",
    });

    assert.match(firstOut, /Installed Vistill/);
    assert.match(firstOut, /Drag the highlighted "vistill" folder/);
    assert.ok(fs.existsSync(path.join(targetDir, "manifest.json")));
    assert.ok(fs.existsSync(path.join(targetDir, "background.js")));

    // Stale file should be replaced cleanly on upgrade, reporting an update.
    fs.writeFileSync(path.join(targetDir, "stale.txt"), "old");
    const secondOut = execFileSync("bash", [installSh, targetDir], {
      env: {
        ...process.env,
        VISTILL_ZIP: zipPath,
        VISTILL_NO_OPEN: "1",
      },
      encoding: "utf8",
    });

    assert.match(secondOut, /Updated Vistill/);
    assert.equal(fs.existsSync(path.join(targetDir, "stale.txt")), false);
    assert.ok(fs.existsSync(path.join(targetDir, "manifest.json")));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("install.sh supports legacy VIDEO_DIGEST_* env vars", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vistill-legacy-env-"));
  try {
    const zipPath = createSampleVistillZip(tmpRoot);
    const customDir = path.join(tmpRoot, "custom-legacy");
    const env = { ...process.env };
    delete env.VISTILL_DIR;
    delete env.VISTILL_ZIP;
    delete env.VISTILL_NO_OPEN;
    env.VIDEO_DIGEST_DIR = customDir;
    env.VIDEO_DIGEST_ZIP = zipPath;
    env.VIDEO_DIGEST_NO_OPEN = "1";

    const out = execFileSync("bash", [installSh], { env, encoding: "utf8" });
    assert.match(out, /Installed Vistill/);
    assert.ok(fs.existsSync(path.join(customDir, "manifest.json")));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("install.sh preserves existing ~/Documents/video-digest in place and defaults fresh installs to ~/Documents/vistill", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vistill-home-test-"));
  try {
    const zipPath = createSampleVistillZip(tmpRoot);

    // Case 1: Existing legacy Video Digest install updates in place.
    const legacyHome = path.join(tmpRoot, "legacy-home");
    const legacyDir = path.join(legacyHome, "Documents", "video-digest");
    const freshVistillDir = path.join(legacyHome, "Documents", "vistill");
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.writeFileSync(path.join(legacyDir, "manifest.json"), '{"name":"Video Digest"}');

    const baseEnv = { ...process.env };
    delete baseEnv.VISTILL_DIR;
    delete baseEnv.VIDEO_DIGEST_DIR;
    delete baseEnv.VIDEO_DIGEST_ZIP;
    delete baseEnv.VIDEO_DIGEST_NO_OPEN;

    const upgradeOut = execFileSync("bash", [installSh], {
      env: {
        ...baseEnv,
        HOME: legacyHome,
        VISTILL_ZIP: zipPath,
        VISTILL_NO_OPEN: "1",
      },
      encoding: "utf8",
    });

    assert.match(upgradeOut, /updating in place to preserve your Chrome extension ID/i);
    assert.match(upgradeOut, /Updated Vistill/);
    assert.match(fs.readFileSync(path.join(legacyDir, "manifest.json"), "utf8"), /"Vistill"/);
    assert.equal(fs.existsSync(freshVistillDir), false);

    // Case 2: Fresh HOME with no legacy folder installs into ~/Documents/vistill.
    const freshHome = path.join(tmpRoot, "fresh-home");
    fs.mkdirSync(freshHome, { recursive: true });
    const freshOut = execFileSync("bash", [installSh], {
      env: {
        ...baseEnv,
        HOME: freshHome,
        VISTILL_ZIP: zipPath,
        VISTILL_NO_OPEN: "1",
      },
      encoding: "utf8",
    });

    const expectedFreshDir = path.join(freshHome, "Documents", "vistill");
    assert.match(freshOut, /Installed Vistill/);
    assert.ok(fs.existsSync(path.join(expectedFreshDir, "manifest.json")));
    assert.equal(fs.existsSync(path.join(freshHome, "Documents", "video-digest")), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("install.sh rejects archives missing manifest.json or wrong extension name without damaging an existing install", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vistill-install-bad-"));
  try {
    const badSrc = path.join(tmpRoot, "bad");
    fs.mkdirSync(badSrc);
    fs.writeFileSync(path.join(badSrc, "readme.txt"), "not an extension");
    const badZip = path.join(tmpRoot, "bad.zip");
    execFileSync("zip", ["-q", badZip, "readme.txt"], { cwd: badSrc });

    const wrongSrc = path.join(tmpRoot, "wrong");
    fs.mkdirSync(wrongSrc);
    fs.writeFileSync(path.join(wrongSrc, "manifest.json"), '{"name":"Other Extension"}');
    const wrongZip = path.join(tmpRoot, "wrong.zip");
    execFileSync("zip", ["-q", wrongZip, "manifest.json"], { cwd: wrongSrc });

    const targetDir = path.join(tmpRoot, "vistill");
    fs.mkdirSync(targetDir);
    fs.writeFileSync(path.join(targetDir, "manifest.json"), '{"name":"Vistill"}');

    for (const archive of [badZip, wrongZip]) {
      assert.throws(() => {
        execFileSync("bash", [installSh, targetDir], {
          env: {
            ...process.env,
            VISTILL_ZIP: archive,
            VISTILL_NO_OPEN: "1",
          },
          stdio: "pipe",
        });
      });
    }

    assert.equal(fs.readFileSync(path.join(targetDir, "manifest.json"), "utf8"), '{"name":"Vistill"}');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("install.ps1 targets Seal-CJH/vistill releases, verifies Vistill, and preserves legacy installs", () => {
  const ps1 = fs.readFileSync(installPs1, "utf8");
  assert.match(ps1, /\$Repo\s*=\s*"Seal-CJH\/vistill"/);
  assert.match(ps1, /releases\/latest/);
  assert.match(ps1, /vistill-\$Tag\.zip/);
  assert.match(ps1, /manifest\.json/);
  assert.match(ps1, /"Vistill"/);
  assert.match(ps1, /VISTILL_DIR/);
  assert.match(ps1, /VIDEO_DIGEST_DIR/);
  assert.match(ps1, /VISTILL_REF/);
  assert.match(ps1, /VIDEO_DIGEST_REF/);
  assert.match(ps1, /Documents\\vistill/);
  assert.match(ps1, /Documents\\video-digest/);
  assert.match(ps1, /chrome:\/\/extensions/);
});
