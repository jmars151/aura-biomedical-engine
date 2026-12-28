#!/usr/bin/env python3
"""Sign a Play AAB with the app's upload key and check the certificate. Passwords stay in-process (env for jarsigner), never printed.
usage: sign-aab.py UNSIGNED SIGNED [REF_CERT]       exit 3 = no key on this machine
REF_CERT: an already-live signed .aab/.apk or the upload certificate (.pem/.cer/.crt); the signed AAB must carry the same
certificate (CERT_MATCH) or the script fails.
Key sources: tools/signing-paths.txt (next to this script), one per line:
    props  <path to keystore.properties-style file: storeFile, storePassword, keyAlias, keyPassword>
    gradle <path to a build.gradle with a signingConfigs block holding quoted storeFile/keyAlias/storePassword/keyPassword>
    keystore <extra folder to look in for the keystore file name>
Paths may use ~ and %ENVVARS%. $KEYSTORE_PROPS (props file) is tried first. First source that exists on this machine wins."""
import os, re, sys, subprocess, tempfile, zipfile, shutil
from pathlib import Path
HERE = Path(__file__).resolve().parent
def expand(p): return Path(os.path.expandvars(os.path.expanduser(p.strip())))
def sources():
    out = []
    if os.environ.get("KEYSTORE_PROPS"): out.append(("props", expand(os.environ["KEYSTORE_PROPS"])))
    extra = []
    f = HERE / "signing-paths.txt"
    if f.is_file():
        for l in f.read_text().splitlines():
            l = l.split("#", 1)[0].strip()
            if not l: continue
            kind, _, rest = l.partition(" ")
            if kind in ("props", "gradle"): out.append((kind, expand(rest)))
            elif kind == "keystore": extra.append(expand(rest))
    return out, extra
def tool(n):
    cands = []
    jh = os.environ.get("JAVA_HOME")
    if jh: cands.append(Path(jh) / "bin" / (n + (".exe" if os.name == "nt" else "")))
    w = shutil.which(n)
    if w: cands.append(Path(w))
    cands += [Path(r"C:\Program Files\Android\Android Studio\jbr\bin") / (n + ".exe")]
    for c in cands:
        if c.is_file(): return str(c)
    sys.exit("missing " + n + " (set JAVA_HOME to a JDK/JBR)")
def read_props(p):
    d = {}
    for l in p.read_text(encoding="utf-8", errors="ignore").splitlines():
        l = l.strip()
        if l and not l.startswith("#") and "=" in l:
            k, v = l.split("=", 1); d[k.strip()] = v.strip()
    return d
def read_gradle(p):
    t = p.read_text(encoding="utf-8", errors="ignore")
    d = {}
    for key in ("storeFile", "keyAlias", "storePassword", "keyPassword"):
        m = re.search(key + r"""\s*[=\s]\s*(?:file\()?\s*['"]([^'"]+)['"]""", t)
        if m: d[key] = m.group(1)
    return d
def cert_sha256(path):
    path = Path(path)
    if path.suffix.lower() in (".pem", ".cer", ".crt"):
        data = None; target = path
    else:
        with zipfile.ZipFile(path) as z:
            n = [x for x in z.namelist() if x.upper().endswith((".RSA", ".DSA", ".EC"))]
            if not n: sys.exit("no signing cert in " + str(path))
            data = z.read(n[0])
        target = Path(tempfile.mkdtemp()) / "c.rsa"; target.write_bytes(data)
    out = subprocess.run([tool("keytool"), "-printcert", "-file", str(target)], capture_output=True, text=True, check=True).stdout
    if data is not None: target.unlink()
    return next(l.split(":", 1)[1].strip() for l in out.splitlines() if l.strip().replace(" ", "").startswith("SHA256:"))
def main():
    if len(sys.argv) < 3: sys.exit(__doc__)
    unsigned, signed = Path(sys.argv[1]), Path(sys.argv[2])
    ref = Path(sys.argv[3]) if len(sys.argv) > 3 else None
    srcs, extra = sources()
    src = next(((k, p) for k, p in srcs if p.is_file()), None)
    if not src: print("no signing configuration found on this machine"); sys.exit(3)
    kind, cfg = src
    pr = read_props(cfg) if kind == "props" else read_gradle(cfg)
    for need in ("storeFile", "storePassword", "keyAlias"):
        if need not in pr: sys.exit("signing config is missing " + need)
    raw = pr["storeFile"]; name = Path(raw.replace("\\", "/")).name
    cands = [Path(raw), cfg.parent / raw, cfg.parent / name] + [e / name for e in extra]
    store = next((c for c in cands if c.is_file()), None)
    if not store: print("keystore file not found on this machine"); sys.exit(3)
    sp = pr["storePassword"]; kp = pr.get("keyPassword") or sp
    env = dict(os.environ, KS_PASS=sp, KEY_PASS=kp)
    part = signed.with_name(signed.name + ".partial")
    r = subprocess.run([tool("jarsigner"), "-keystore", str(store), "-storepass:env", "KS_PASS", "-keypass:env", "KEY_PASS",
                        "-sigalg", "SHA256withRSA", "-digestalg", "SHA-256", "-signedjar", str(part), str(unsigned), pr["keyAlias"]],
                       capture_output=True, text=True, env=env)
    if r.returncode:
        msg = ((r.stdout or "") + (r.stderr or "")).replace(sp, "***").replace(kp, "***").replace(str(store), "[store]")
        sys.exit("jarsigner failed: " + msg[-300:])
    part.replace(signed)
    v = subprocess.run([tool("jarsigner"), "-verify", str(signed)], capture_output=True, text=True)
    ok = "jar verified" in (v.stdout + v.stderr).lower()
    got = cert_sha256(signed)
    print("VERIFY_OK", ok); print("CERT_SHA256", got); print("SIGNED", signed, signed.stat().st_size)
    if not ok: sys.exit("verify failed")
    if ref:
        m = got == cert_sha256(ref); print("CERT_MATCH", m)
        if not m: sys.exit("certificate differs from the reference; NOT the Play upload key")
main()
