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

## Подсказки для выделенного текста
- `overlay/vela/selection/`: чистая библиотека без сети и без `//chrome`. `Recognize(текст, Context)` отдаёт одно значение или ничего: сомнение всегда
  решается в пользу «ничего». `scan` читает числа, дальше по файлу на вид: `money`, `units`, `calculator`, `clock`, `contacts`, `serbian`.
  Работает синхронно до открытия меню (обычно десятки микросекунд), поэтому пункты не прыгают, и в инкогнито тоже.
- Новая единица или валюта: строка в таблице `kUnits` или `kCurrencies` и случаи в `tests/selection/cases.json`. Проверка без браузера:
  `build.py build dev vela:selection_test`, затем `node --test tests/selection/recognizer.test.mjs`.
- `RateService` (`rates.cc`) скачивает общую таблицу курсов, только когда меню открыто на сумме и таблице больше 12 часов. Сумма и валюта не
  отправляются. Таблица лежит в `Local State`, без сети показывается с её датой.
- `SelectionMenuObserver` добавляет не больше двух карточек. Если выделено только значение, перевод сам не запрашивается: остаётся «Перевести».
- Настройки: `vela.selection_options` в профиле, `velaPrivate.getSelectionOptions/setSelectionOptions`, страница `modules/core/selection/`.

Команды меню Vela занимают номера 56900–56931; статистику Chromium для них обходит `IsVelaMenuCommand`, иначе браузер аварийно завершится.
