<p align="center"><img src="branding/velum.svg" width="96" alt=""></p>
<h1 align="center">Velum</h1>
<p align="center">Браузер для Windows на основе Chromium: аналог Яндекс Браузера без сбора данных, рекламы и навязанных сервисов.<br>Открытый исходный код.</p>
<p align="center"><a href="https://github.com/monopo228/velum/releases/latest"><b>Скачать Velum для Windows</b></a></p>

*A browser for Windows based on Chromium: translation, reading aloud, video downloads, documents, ad blocking and encrypted sync, without data collection. The interface is in English, German, Spanish and Russian.*

![Табло Velum](docs/start.png)

> **Ранняя версия.** Velum — небольшой любительский проект, ошибки возможны: [сообщите о них](https://github.com/monopo228/velum/issues).

## Что он умеет
**Табло и вкладки**
- Табло с крупными плитками: логотипы и цвета сайтов подбираются сами, есть папки, темы, фоны и своя сетка.
- Нажатие по открытой вкладке прокручивает страницу наверх, второе возвращает обратно.
- Нажатие по имени сайта в адресной строке открывает его главную страницу.
- Кнопка быстрого доступа: Google, ChatGPT, Claude, Gemini или любой сайт.
- Интерфейс на русском, английском, немецком и испанском. Язык берётся из Windows, его можно сменить в настройках.
- Все функции лежат в обычных настройках по разделам, поиск по ним работает.

**Перевод и чтение**
- Перевод выделенного текста прямо в меню правой кнопки, слова по Shift, страницы целиком, субтитров и текста на картинках.
- Озвучивание статей живым голосом. Голос работает на вашем компьютере.

**Видео и файлы**
- Видео само продолжается в маленьком окне, когда вы уходите с вкладки. Там же пауза, скорость и громкость.
- Скачивание видео, звука и фото с выбором качества и отрезка.
- PDF, Word, Excel, PowerPoint и другие документы открываются во вкладке.
- Поиск QR-кодов на странице, в картинках и видео.

**Свобода**
- Вставка текста там, где сайт её запретил.
- Своё меню на картинках там, где сайт отключил правую кнопку.
- Блокировщик рекламы uBlock Origin Lite уже внутри.

**Ваши данные**
- Перенос закладок, истории и Табло из Яндекс Браузера, Chrome, Edge, Opera, Brave и Vivaldi. Для паролей есть пошаговая подсказка.
- Синхронизация Табло, закладок и паролей через папку вашего облака или WebDAV. Данные шифруются до отправки, хранилище видит только зашифрованные файлы.
- Обновления с GitHub с проверкой цифровой подписи.

## Приватность, честно
У Velum нет своих серверов, учётных записей, рекламы и сбора статистики. Но браузер не может совсем ни с кем не общаться:

| Что | Куда обращается |
|---|---|
| Сайты и поиск | на сами сайты и в выбранную поисковую систему |
| Перевод | текст уходит выбранной службе перевода, по умолчанию Google |
| Обновления | GitHub |
| Синхронизация, если включена | в хранилище, которое выбрали вы, только в зашифрованном виде |
| Защита Chromium | некоторые серверы Google, например списки отозванных сертификатов |
| Голос для озвучивания | модель один раз скачивается с Hugging Face |

Защита Chromium (песочница, изоляция сайтов, проверка сертификатов) не ослаблена.

## Установка
1. Скачайте `Velum-…-Setup.exe` со страницы [выпусков](https://github.com/monopo228/velum/releases/latest). Нужна 64-разрядная Windows 10 или 11.
2. Windows может предупредить о неизвестном издателе: у программы пока нет платной подписи. Контрольная сумма файла видна на странице выпуска.
3. При первом запуске Velum предложит перенести данные из другого браузера.

Velum ставится только для вас, права администратора не нужны. `Velum-…-Update.exe` скачивать не надо, он для автоматического обновления.

## Чего пока нет
- Входа через Google для синхронизации: сейчас папка Google Диска на компьютере или WebDAV.
- Просмотра Netflix и похожих сервисов в полном качестве: для этого нужна лицензия Google Widevine.
- Версий для macOS, Linux и телефонов.

Остальное: [известные проблемы](KNOWN_ISSUES.md).

## Для разработчиков
Здесь лежат правки к Chromium, а не он сам: `patches/` (короткие точки подключения), `overlay/` (код на C++), `modules/core/` (встроенное расширение), `tools/` (сборка), `tests/`. Начните с [ARCHITECTURE.md](ARCHITECTURE.md) и [BUILD.md](BUILD.md). Устройство и слабые места синхронизации: [docs/SYNC.md](docs/SYNC.md).

## Лицензии
Код Velum: [BSD 3-Clause](LICENSE). Программы внутри установщика сохраняют свои лицензии, их исходный код:

| Программа | Лицензия | Исходный код |
|---|---|---|
| Chromium | BSD и другие, список на странице `chrome://credits` | [chromium.googlesource.com](https://chromium.googlesource.com/chromium/src) |
| uBlock Origin Lite | GPL 3 | [uBOL-home](https://github.com/uBlockOrigin/uBOL-home) |
| FFmpeg | GPL 3 | [FFmpeg](https://github.com/FFmpeg/FFmpeg), [сборка](https://github.com/yt-dlp/FFmpeg-Builds) |
| yt-dlp | Unlicense | [yt-dlp](https://github.com/yt-dlp/yt-dlp) |
| Deno | MIT | [deno](https://github.com/denoland/deno) |

Точные версии: `tools/bundle_media.py` и `tools/bundle_ublock.py`. Лицензии библиотек лежат рядом с их кодом в папках `vendor`.

Velum не связан с Google и Яндексом и ими не одобрен. Названия и товарные знаки принадлежат их владельцам.

---
**In English.** Velum is an open source Chromium-based browser for Windows with a Russian interface: a tile start page, built-in translation, reading aloud with a local voice, video in a floating window, media downloads, document viewer, ad blocking and end-to-end encrypted sync through your own storage. No servers, accounts, ads or telemetry of its own.
