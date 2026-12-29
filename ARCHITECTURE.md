# Архитектура

| Слой | Где | Что в нём |
|---|---|---|
| Chromium | `E:\BrowserSSD\src` | Официальный архив lite, версия 159.0.8154.113 |
| Патчи | `patches/*.patch`, порядок в `series` | Короткие точки подключения, по одной теме на файл |
| Нативный код | `overlay/vela/` → `src/vela/` | Логика на C++, без зависимости от `//chrome` |
| Встроенное расширение | `modules/core/` → `vela_core/` рядом с `chrome.dll` | Плитки, документы, перевод, речь, QR, вставка, синхронизация |
| Инструменты | `tools/` | Загрузка зависимостей, сборка, патчи |

## Патчи
- `build-localized-windows`: скрипт сборки падал на русском выводе `icacls`.
- `tab-click-scroll`: клик по активной вкладке → `vela::ToggleScrollToTop`. Скрипт работает в изолированном мире страницы, позиция хранится там же, отдельно для каждой вкладки.
- `omnibox-domain-click`: клик по домену в адресной строке без фокуса → `vela::GetSiteRootUrl`. Ctrl открывает в фоновой вкладке; начало перетаскивания превращает нажатие в обычное выделение.
- `branding`: имя, отдельный профиль `%LOCALAPPDATA%\Velum\User Data`, свои идентификаторы Windows.
- `defaults`: кнопка быстрого доступа (кнопка «Домой», по умолчанию google.com), автоматическое видео в окне разрешено, `vela::AddFeatureDefaults` задаёт функции Chromium в одном месте.
- `core-extension`: загрузка `vela_core` как встроенного расширения. Идентификатор `licifohjoibdhepofcjkfeopmfemedmi`.

## Модули расширения
Каждый модуль в своей папке, экспортирует `init()` из `background.js`, настройки под `settings.<модуль>`. Подробно: `docs/MODULES.md`.

## Мост C++ ↔ расширение
`chrome.velaPrivate` доступен только Vela Core (список в `_api_features.json`). Схема: `overlay/chrome/common/extensions/api/vela_private.json`, реализация: `overlay/chrome/browser/extensions/api/vela_private/`.
- Перевод в меню: `TranslateMenuObserver` посылает `onTranslationRequested`, расширение отвечает `setTranslation`, открытое меню обновляется. В инкогнито строка не показывается: текст не должен уходить без явного действия.
- Кнопка быстрого доступа: `getQuickButton` / `setQuickButton`; значок хранится в `vela.quick_button` и привязан к адресу.
- Скачивание: `describeMedia`, `startMedia`, `cancelMedia`, `getMediaTasks`, `updateMediaTools`, событие `onMediaProgress`.

## Скачивание видео, звука и фото
- Окно: `modules/core/media/index.html` в нативном пузыре под кнопкой ⋯ (`vela_address_buttons.cc`, `ShowMediaWindow`). Щелчки по странице его не закрывают (правка в `extension_popup.cc`).
- `overlay/vela/media/`: `MediaService` запускает yt-dlp и ffmpeg из папки `media_tools` рядом с программой и складывает готовый файл в папку загрузок и в список загрузок. Командная строка собирается только в C++ из проверенных полей, адреса только http и https. Cookies и входы не передаются.
- `MediaToolUpdater` раз в сутки, когда окно открывают, берёт новый выпуск yt-dlp с GitHub: подпись OpenPGP ключом yt-dlp, сумма SHA-256, пробный запуск. Копия в `<профиль>/Vela Media/<версия>`, при неудаче работает прежняя или встроенная.
- `media/content.js`: своё меню на картинке, если сайт отменил контекстное меню и ничего не показал. `media/page.js` ищет картинки и плееры на странице, знает адреса фото Google Карт.

Команды меню Vela занимают номера 56900–56903; статистику Chromium для них обходит `IsVelaMenuCommand`, иначе браузер аварийно завершится.
