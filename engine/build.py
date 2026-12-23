# SPDX-License-Identifier: EUPL-1.2
# Copyright (c) 2026 PixLlama contributors
"""Build the standalone WLED preview from the pinned MeowScript archive."""
import gzip
import hashlib
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public/assets/wled"
DIGEST = "703b94bd0c411e566103e85a31db9bc9b22dc7dec50ffc9b7ea939488677d5d1"
HEADER = "// Modified 2026-12-22 by PixLlama contributors (EUPL-1.2): "
# Use the connected controller for palettes with ambiguous or conflicting
# redistribution terms. Ten others were already omitted by MeowScript.
EXCLUDE = [13, 18, 20, 21, 22, 30, 34, 37, 38, 40, 41, 42, 43]


def adapt(tree):
    path = tree / "src/palettes.cpp"
    s = path.read_text()
    for i in EXCLUDE:
        name = re.search(r"^  (\w+_gp),\s+//%d-" % i, s, re.M)[1]
        s, count = re.subn(r"const uint8_t %s\[\] PROGMEM = \{.*?\};\n" % name, "", s, flags=re.S)
        if count != 1:
            raise ValueError(name)
        s = s.replace("  " + name + ",", "  not_included_gp,")
    path.write_text(HEADER + "omit thirteen more gradient tables.\n" + s)
    path = tree / "src/FX_fcn.cpp"
    s = path.read_text()
    point = "  const int umCount   = usermodPalettes.size();"
    if s.count(point) != 1:
        raise ValueError("unexpected palette loader")
    path.write_text(HEADER + "accept a controller palette after resolving the effect default.\n" +
                    s.replace(point, """  extern bool previewPalette(CRGBPalette16 &, uint8_t);
  if (previewPalette(targetPalette, pal)) return;
""" + point))
    path = tree / "src/sim_service.cpp"
    # Keep the screen output linear, but restore the lookup tables used
    # internally by WLED effects (WLED 16.0.1, wled00/colors.cpp).
    service, changed = re.subn(r"void NeoGammaWLEDMethod::calcGammaTable\(float\) \{[^\n]*", """
void NeoGammaWLEDMethod::calcGammaTable(float gamma) {
  gammaT[0] = gammaT_inv[0] = 0;
  for (unsigned i = 1; i < 256; ++i) {
    gammaT[i] = powf(i / 255.0f, gamma) * 255.0f + 0.5f;
    gammaT_inv[i] = powf((i - 0.5f) / 255.0f, 1.0f/gamma) * 255.0f + 0.5f;
  }
}
extern "C" __attribute__((export_name("gamma"))) void previewGamma(float value) {
  if (value >= 1 && value <= 5) NeoGammaWLEDMethod::calcGammaTable(value);
}""", path.read_text())
    if changed != 1:
        raise ValueError("unexpected gamma shim")
    service = service.replace("NeoGammaWLEDMethod::calcGammaTable(1.0f);", "")
    path.write_text(HEADER + "load RGB stops and restore WLED effect gamma tables.\n" +
                    service + "\n" + (ROOT / "engine/palette.cpp").read_text())
    (tree / "REBUILD.txt").write_text("""PixLlama preview engine. Modified 2026-12-22 under EUPL-1.2.
Based on MeowScript web-simulator-1.0.8, WLED 16.0.1.
See the adjacent NOTICE and LICENSE, and /assets/wled/about.html.
This directory contains the exact C++ and shim inputs. Do not rerun prepare.py
(it would replace the modified sources). Use clang++ and wasm-ld as described
in README.md, or reproduce this build with Zig 0.14.1 on PATH from this folder:
  printf '#!/bin/sh\\nexec zig clang "$@"\\n' > cc
  printf '#!/bin/sh\\nexec zig wasm-ld "$@"\\n' > ld
  chmod +x cc ld
  CLANG=./cc WASM_LD=./ld bash build.sh
The unbundled JavaScript worker is served verbatim alongside the module.
Additional gradient tables omitted by PixLlama, by ID in upstream palettes.tsv:
""" + str(EXCLUDE) + "\n")


def build(tree, zig):
    # Make a deterministic source copy before compiling. No object files or host paths.
    with (OUT / "source.tgz").open("wb") as raw, gzip.GzipFile(filename="", fileobj=raw, mode="wb", mtime=0) as gz, tarfile.open(fileobj=gz, mode="w") as tar:
        for p in sorted(tree.rglob("*")):
            if p.is_file():
                info = tar.gettarinfo(str(p), arcname="sim-engine/" + p.relative_to(tree).as_posix())
                info.uid = info.gid = info.mtime = 0
                info.uname = info.gname = ""
                info.mode = 0o644
                with p.open("rb") as source:
                    tar.addfile(info, source)
    for name in ["LICENSE", "NOTICE", "FDL-1.2.txt", "GPL-2.0.txt", "palettes.tsv"]:
        shutil.copyfile(tree / name, OUT / (name if "." in name else name + ".txt"))
    for name, cmd in [("cc", "clang"), ("ld", "wasm-ld")]:
        path = tree / name
        path.write_text('#!/bin/sh\nexec "$ZIG" ' + cmd + ' "$@"\n')
        path.chmod(0o700)
    subprocess.run(["env", "ZIG=" + zig, "CLANG=./cc", "WASM_LD=./ld", "bash", "build.sh"],
                   cwd=tree, check=True)
    shutil.copyfile(tree / "build/effects.wasm", OUT / "effects.wasm")


if __name__ == "__main__":
    archive = Path(sys.argv[1])
    if hashlib.sha256(archive.read_bytes()).hexdigest() != DIGEST:
        sys.exit("Unexpected upstream archive")
    with tempfile.TemporaryDirectory() as folder:
        with tarfile.open(archive) as tar:
            tar.extractall(folder, filter="data")
        tree = next(Path(folder).glob("*/web-simulator/tools/sim-engine"))
        adapt(tree)
        build(tree, str(Path(sys.argv[2]).resolve()))
