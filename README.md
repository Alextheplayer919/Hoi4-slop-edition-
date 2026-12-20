# Frontline 1936

HOI4-style grand strategy for Android. Real 1936 world map, every Natural Earth admin-1 province kept (no merging).

- `tools/build_map.py` turns Natural Earth admin-1 + populated places into `www/data` (runs in CI).
- `sim/` is Rust compiled to WebAssembly: province rasteriser, picking, adjacency, supply flood fill.
- `www/` is the canvas renderer and UI, wrapped into an APK with Capacitor.
- `.github/workflows/android.yml` builds the debug APK. Download it from the run's artifacts.

Stage 1: map, tap-to-inspect, political and supply map modes.
Next: fronts and generals, combat, resources and production, focus tree, research, AI.
