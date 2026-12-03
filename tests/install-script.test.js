const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const installSh = path.join(root, "scripts", "install.sh");
const installPs1 = path.join(root, "scripts", "install.ps1");

test("install.sh passes bash syntax check and installs/updates cleanly from an extension ZIP", () => {
  execFileSync("bash", ["-n", installSh], { stdio: "pipe" });

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vd-install-test-"));
  try {
    const zipPath = path.join(tmpRoot, "sample.zip");
    execFileSync("zip", ["-q", zipPath, "manifest.json", "background.js"], {
      cwd: root,
    });

    const targetDir = path.join(tmpRoot, "video-digest");
    const firstOut = execFileSync("bash", [installSh, targetDir], {
      env: {
        ...process.env,
        VIDEO_DIGEST_ZIP: zipPath,
        VIDEO_DIGEST_NO_OPEN: "1",
      },
      encoding: "utf8",
    });

    assert.match(firstOut, /Installed Video Digest/);
    assert.ok(fs.existsSync(path.join(targetDir, "manifest.json")));
    assert.ok(fs.existsSync(path.join(targetDir, "background.js")));

    // Stale file should be replaced cleanly on upgrade, reporting an update.
    fs.writeFileSync(path.join(targetDir, "stale.txt"), "old");
    const secondOut = execFileSync("bash", [installSh, targetDir], {
      env: {
        ...process.env,
        VIDEO_DIGEST_ZIP: zipPath,
        VIDEO_DIGEST_NO_OPEN: "1",
      },
      encoding: "utf8",
    });

    assert.match(secondOut, /Updated Video Digest/);
    assert.equal(fs.existsSync(path.join(targetDir, "stale.txt")), false);
    assert.ok(fs.existsSync(path.join(targetDir, "manifest.json")));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("install.sh rejects archives missing manifest.json without damaging an existing install", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vd-install-bad-"));
  try {
    const badSrc = path.join(tmpRoot, "bad");
    fs.mkdirSync(badSrc);
    fs.writeFileSync(path.join(badSrc, "readme.txt"), "not an extension");
    const badZip = path.join(tmpRoot, "bad.zip");
    execFileSync("zip", ["-q", badZip, "readme.txt"], { cwd: badSrc });

    const targetDir = path.join(tmpRoot, "video-digest");
    fs.mkdirSync(targetDir);
    fs.writeFileSync(path.join(targetDir, "manifest.json"), '{"name":"Video Digest"}');

    assert.throws(() => {
      execFileSync("bash", [installSh, targetDir], {
        env: {
          ...process.env,
          VIDEO_DIGEST_ZIP: badZip,
          VIDEO_DIGEST_NO_OPEN: "1",
        },
        stdio: "pipe",
      });
    });

    assert.ok(fs.existsSync(path.join(targetDir, "manifest.json")));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("install.ps1 targets Seal-CJH/video-digest releases and verifies manifest.json", () => {
  const ps1 = fs.readFileSync(installPs1, "utf8");
  assert.match(ps1, /\$Repo\s*=\s*"Seal-CJH\/video-digest"/);
  assert.match(ps1, /releases\/latest/);
  assert.match(ps1, /manifest\.json/);
  assert.match(ps1, /"Video Digest"/);
  assert.match(ps1, /chrome:\/\/extensions/);
});
