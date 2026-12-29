# Сборка с нуля

Нужно: Windows 11 x64, около 80 ГБ на SSD, 32 ГБ памяти, Git, Python 3.14, Node 24.

1. Visual Studio 2026 Build Tools: `VCTools`, `VC.Tools.x86.x64`, `VC.ATL`, `VC.ATLMFC`. Windows SDK 10.0.28000 вместе с Debugging Tools.
2. `E:\BrowserSSD`: распаковать `chromium-<версия>-lite.tar.xz` в `src` (сверить sha256 с файлом `.hashes`). `tar` из Git Bash не создаёт ссылки на ещё не распакованные файлы: скопировать их цели по журналу.
3. Клонировать `depot_tools` в `E:\BrowserSSD\depot_tools`.
4. `py -3.14 -I tools/fetch_win_deps.py --src E:/BrowserSSD/src`. Намеренно не нужны: `dawn/.../ninja`, `openscreen/.../buildtools/win`, `openscreen/.../llvm-build`, `devtools-frontend/src/node_modules` (уже в архиве).
5. `rc.exe`: `https://storage.googleapis.com/chromium-browser-clang/rc/<sha1 из build/toolchain/win/rc/win/rc.exe.sha1>` → `build/toolchain/win/rc/win/rc.exe`, сверить sha1.
6. `patches.py apply`, `build.py gen dev`, `build.py build dev -j 11`.

Первая сборка на Ryzen 5 7500F: около 90 тысяч шагов, по начальному темпу примерно 4 часа. В выводе siso буква `F` означает «завершено», а не «ошибка». Ошибки ищите в `out/dev/siso_output`.

## Release и установщик
1. Профиль PGO: имя в `chrome/build/win64.pgo.txt`, файл с `https://storage.googleapis.com/chromium-optimization-profiles/pgo_profiles/<имя>` в `chrome/build/pgo_profiles/`. Сверить sha1: он стоит в имени третьим с конца блоком.
2. `build.py gen release`, затем `installer.py release`.
3. Метка времени в выпуске закреплена (`overlay/vela/build_timestamp.py`): без этого каждый новый номер Velum пересобирал бы всё целиком, это 2–3 часа.
