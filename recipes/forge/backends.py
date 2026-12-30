"""Assemble Forge's bin/ and backend/ tree, testing each optional toolchain."""

import hashlib
import os
import shutil
import subprocess
import tarfile
import tomllib
from pathlib import Path
from urllib.request import urlopen

windows = os.name == "nt"
prefix = Path(os.environ["LIBRARY_PREFIX" if windows else "PREFIX"])
root = prefix if windows else prefix / "libexec" / "forge"
exe = ".exe" if windows else ""
rustc = prefix / "bin" / f"rustc{exe}"
host = next(
    line.split()[1]
    for line in subprocess.check_output([rustc, "-vV"], text=True).splitlines()
    if line.startswith("host:")
)
intel_mac = host == "x86_64-apple-darwin"
plugin = next(Path("backend").glob("*rustc_codegen_forge.*"))
forge = root / "bin" / f"forge{exe}"


def component(manifest, name, destination):
    package = manifest["pkg"][name]["target"][host]
    archive = Path(f"{name}.tar.xz")
    with urlopen(package["xz_url"], timeout=180) as response, archive.open("wb") as out:
        shutil.copyfileobj(response, out)
    with archive.open("rb") as data:
        if hashlib.file_digest(data, "sha256").hexdigest() != package["xz_hash"]:
            raise ValueError(f"Checksum mismatch for {package['xz_url']}")

    # Rust distribution archives nest each component under <archive>/<component>/.
    def strip_prefix(member, path):
        parts = member.name.split("/")[2:]
        if parts and parts[0] in ("bin", "lib", "libexec"):
            return tarfile.data_filter(member.replace(name="/".join(parts)), path)
        return None

    with tarfile.open(archive) as tar:
        tar.extractall(destination, filter=strip_prefix)
    archive.unlink()


def install_plugin(source, directory, compiler):
    directory.mkdir(parents=True, exist_ok=True)
    dest = directory / plugin.name
    shutil.copyfile(source, dest)
    marker = dest.with_suffix(".rustc-version")
    marker.write_bytes(subprocess.check_output([compiler, "-vV"]))


# Forge resolves symlinks and looks for ../backend relative to its real binary.
forge.parent.mkdir(parents=True, exist_ok=True)
shutil.copy("bin/" + forge.name, forge)
if windows:
    shutil.copy(forge, forge.with_name("rforge.exe"))
else:
    for command in ("forge", "rforge"):
        (prefix / "bin" / command).symlink_to("../libexec/forge/bin/forge")
install_plugin(plugin, root / "backend", rustc)

home = Path.cwd() / "smoke-home"
home.mkdir()
env = dict(
    os.environ,
    HOME=str(home),
    USERPROFILE=str(home),
    RUSTUP_HOME=str(home),
    FORGE_EXPERIMENTAL_WINDOWS="1",
)
for key in ("FORGE_HOME", "FORGE_BACKEND", "RUSTC", "RUSTC_BOOTSTRAP"):
    env.pop(key, None)
# On Intel Mac the build directory is itself a Cargo workspace.
smoke = home / "smoke"
(smoke / "src").mkdir(parents=True)
(smoke / "Cargo.toml").write_text(
    '[workspace]\n[package]\nname = "smoke"\nversion = "0.1.0"\n'
)
(smoke / "src/main.rs").write_text('fn main() { println!("Forge backend loaded"); }\n')

for path in sorted(Path.cwd().glob("channel-rust-*.toml")):
    manifest = tomllib.loads(path.read_text())
    version = path.stem.removeprefix("channel-rust-")
    if version == "nightly":
        version += "-" + manifest["date"]
    toolchain = home / "toolchains" / f"{version}-{host}"
    compiler = toolchain / "bin" / rustc.name
    for name in ("cargo", "rustc", "rust-std"):
        component(manifest, name, toolchain)

    source = plugin.parent / version / plugin.name
    if intel_mac:
        component(manifest, "rustc-dev", toolchain)
        subprocess.run(
            ["cargo", "build", "--locked", "--release", "-p", "rustc_codegen_forge"],
            env=dict(
                os.environ,
                RUSTC=str(compiler),
                RUSTC_BOOTSTRAP="1",
                RUSTFLAGS=f"{os.environ['RUSTFLAGS']} -Lnative={toolchain}/lib",
            ),
            check=True,
        )
        source = Path("target/release") / plugin.name
    install_plugin(source, root / "backend" / version, compiler)
    subprocess.run(
        [forge, f"+{version}", "run", "--offline", "--no-llvm-fallback", "--no-store"],
        cwd=smoke,
        env=env,
        check=True,
    )
    shutil.rmtree(toolchain)

if host.endswith("-apple-darwin"):
    # Keep upstream signatures intact for the smoke tests. Rattler relinks
    # and signs the plugins after we remove Cargo's temporary install names.
    for dest in (root / "backend").rglob(plugin.name):
        subprocess.run(["install_name_tool", "-id", dest.name, dest], check=True)
