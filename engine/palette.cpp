// Copyright (c) 2026 PixLlama contributors. SPDX-License-Identifier: EUPL-1.2
// One instance per virtual strip. Never accept offsets into engine memory.
static uint8_t stops[32 * 4];
static int overrideId = -1;
static CRGBPalette16 supplied;

extern "C" EXPORT(stops) uint8_t *previewStops() { return stops; }
extern "C" EXPORT(load) int previewLoad(int id, int count) {
  if (id < 6 || id > 255 || count < 2 || count > 32) return 0;
  // WLED returns already sampled 16-entry palettes at 0,16,...,240.
  bool sampled = count == 16;
  for (int i = 0; i < count; ++i) {
    if (stops[i*4] != i*16) sampled = false;
    if (i && stops[i*4] < stops[i*4-4]) return 0;
  }
  if (sampled) {
    for (int i = 0; i < 16; ++i)
      supplied[i] = CRGB(stops[i*4+1], stops[i*4+2], stops[i*4+3]);
  } else {
    // FastLED scans to a 255 terminator. Never let it scan past our buffer.
    if (stops[0] || stops[(count-1)*4] != 255) return 0;
    supplied.loadDynamicGradientPalette(stops);
  }
  overrideId = id;
  return 1;
}

bool previewPalette(CRGBPalette16 &out, uint8_t id) {
  if (overrideId != id) return false;
  out = supplied;
  return true;
}
