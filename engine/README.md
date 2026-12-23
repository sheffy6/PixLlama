# Optional WLED preview engine

PixLlama communicates with an independent, unbundled browser worker through messages. It sends a strip length, WLED parameters, optional RGB stops, an effect clock and an instance ID. The worker returns packed RGB bytes. It has no controller access in the protocol. A browser can run PixLlama with this component disabled or unavailable.

## Copyright and distribution

Based on [WLED v16.0.1](https://github.com/wled/WLED/tree/29b389df1c1aaec6ff53aea742d17063b985906c) © 2016–present Christian Schwinne and individual WLED contributors, and the [MeowScript simulator](https://github.com/MeowScript-LLC/fx-eupl-src/tree/web-simulator-1.0.8) © 2026 MeowScript LLC. Modified December 22, 2026 by PixLlama contributors. The engine, its modifications and standalone worker are provided under [EUPL 1.2](../public/assets/wled/LICENSE.txt), without warranty. The application retains its MIT license.

PixLlama added a worker, a bounded palette loader and the internal WLED gamma tables. It omits the 13 additional gradient tables credited to Nevit Dilmen or GMT, in addition to the ten left out upstream. Connected installations receive those entries as data from WLED. The upstream attribution table describes the unmodified simulator. The exception list is recorded in REBUILD.txt in the source archive.

Distribute [the entire component directory](../public/assets/wled) together. It includes the exact modified C++ sources and shims, original build script, unminified worker, copyright and warranty notices, EUPL text, third-party texts, palette attribution and dated changes. The server makes these files accessible at `/assets/wled/about.html` on each installation without a login. The release test checks the files against the packaged installer. Preserve this directory if you repackage the application.

## Rebuild

The normal PixLlama build needs no extra compiler. For an offline rebuild of the binary, extract [source.tgz](../public/assets/wled/source.tgz) and follow REBUILD.txt. The pinned compiler is Zig 0.14.1 with Clang and LLD 19.1.7. Only the math functions log10 and pow are imported.

To regenerate from the upstream snapshot, use Python 3.12 or newer, Node 26 and Zig 0.14.1. The build checks the archive SHA-256 before extraction.

```sh
curl -fLsS https://codeload.github.com/MeowScript-LLC/fx-eupl-src/tar.gz/refs/tags/web-simulator-1.0.8 -o /tmp/wled-simulator.tgz
python3 engine/build.py /tmp/wled-simulator.tgz "$(command -v zig)"
node engine/index.mjs
node --test tests/engine.test.mjs
```

The generator reads slot names, flags and palette availability from the built module and attribution list. Before updating a pin, review upstream changes, notices, missing palettes and the supported firmware. Rebuild from the resulting source archive, verify the binary, then update the reviewed hashes in the engine test. The browser suite also covers module failure, custom colors, reduced motion and mobile controls.
