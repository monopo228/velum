// Part of Vela.

#include "vela/text/text.h"

#include <algorithm>
#include <string>

#include "base/check.h"
#include "base/i18n/rtl.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"

namespace vela {
namespace {

struct Entry {
  std::u16string_view russian;
  std::u16string_view english;
  std::u16string_view german;
  std::u16string_view spanish;
};

constexpr Entry kEntries[] = {
    // What the context menu says about the selected text.
    {u"Валюта", u"Currency", u"Währung", u"Moneda"},
    {u"курс на", u"rate of", u"Kurs vom", u"cambio del"},
    {u"Узнаю курс…", u"Looking up the rate…", u"Kurs wird abgerufen…",
     u"Consultando el cambio…"},
    {u"Курс не получен", u"No rate available", u"Kein Kurs verfügbar",
     u"Cambio no disponible"},
    {u"Другие единицы", u"Other units", u"Andere Einheiten",
     u"Otras unidades"},
    {u"По вашему времени", u"Your time", u"Ihre Zeit", u"Tu hora"},
    {u"Результат", u"Result", u"Ergebnis", u"Resultado"},
    {u"Копировать номер", u"Copy number", u"Nummer kopieren",
     u"Copiar número"},
    {u"Написать письмо", u"Write an email", u"E-Mail schreiben",
     u"Escribir un correo"},
    {u"Показать на карте", u"Show on the map", u"Auf der Karte zeigen",
     u"Mostrar en el mapa"},
    {u"Заменить на кириллицу", u"Change to Cyrillic",
     u"In Kyrillisch umwandeln", u"Cambiar a cirílico"},
    {u"Заменить на латиницу", u"Change to Latin letters",
     u"In Lateinschrift umwandeln", u"Cambiar a alfabeto latino"},
    {u"Копировать кириллицей", u"Copy in Cyrillic", u"Kyrillisch kopieren",
     u"Copiar en cirílico"},
    {u"Копировать латиницей", u"Copy in Latin letters",
     u"In Lateinschrift kopieren", u"Copiar en alfabeto latino"},
    // The menu and the buttons of the address bar.
    {u"Показать оригинал", u"Show original", u"Original anzeigen",
     u"Mostrar original"},
    {u"Перевести страницу", u"Translate page", u"Seite übersetzen",
     u"Traducir página"},
    {u"Показать страницу без перевода", u"Show the page untranslated",
     u"Seite ohne Übersetzung anzeigen", u"Mostrar la página sin traducir"},
    {u"Оригинал", u"Original", u"Original", u"Original"},
    {u"Перевести", u"Translate", u"Übersetzen", u"Traducir"},
    {u"Найти на странице", u"Find on page", u"Auf der Seite suchen",
     u"Buscar en la página"},
    {u"Изменить закладку", u"Edit bookmark", u"Lesezeichen bearbeiten",
     u"Editar marcador"},
    {u"Добавить в закладки", u"Add bookmark", u"Lesezeichen hinzufügen",
     u"Añadir a marcadores"},
    {u"Скопировать адрес", u"Copy address", u"Adresse kopieren",
     u"Copiar dirección"},
    {u"Скачать видео, фото или звук", u"Download video, photos or audio",
     u"Video, Fotos oder Ton herunterladen", u"Descargar vídeo, fotos o audio"},
    {u"Сохранить страницу", u"Save page", u"Seite speichern",
     u"Guardar página"},
    {u"Печать", u"Print", u"Drucken", u"Imprimir"},
    {u"Действия со страницей", u"Page actions", u"Seitenaktionen",
     u"Acciones de la página"},
    {u"Копировать", u"Copy", u"Kopieren", u"Copiar"},
    {u"Копировать адрес страницы", u"Copy the address of the page",
     u"Adresse der Seite kopieren", u"Copiar la dirección de la página"},
    {u"Масштаб страницы: ", u"Page zoom: ", u"Seitenzoom: ",
     u"Zoom de la página: "},
    {u"Введите запрос или адрес", u"Search or enter an address",
     u"Suchen oder Adresse eingeben", u"Busca o escribe una dirección"},
    {u"Настроить синхронизацию", u"Set up sync", u"Synchronisierung einrichten",
     u"Configurar la sincronización"},
    {u"Закладки, пароли и Табло", u"Bookmarks, passwords, tiles",
     u"Lesezeichen und Passwörter", u"Marcadores y contraseñas"},
    {u"Синхронизация включена", u"Sync is on", u"Synchronisierung ist an",
     u"Sincronización activada"},
    {u"Все данные сохранены", u"All data are saved",
     u"Alle Daten sind gesichert", u"Todos los datos están guardados"},
    {u"Обновляю данные…", u"Updating the data…",
     u"Daten werden aktualisiert…", u"Actualizando los datos…"},
    {u"Синхронизация остановилась", u"Sync has stopped",
     u"Synchronisierung angehalten", u"La sincronización se detuvo"},
    {u"Нажмите, чтобы узнать почему", u"Click to find out why",
     u"Klicken, um den Grund zu sehen", u"Haz clic para ver el motivo"},
    {u"Режим инкогнито", u"Incognito mode", u"Inkognitomodus",
     u"Modo incógnito"},
    {u"Закладки", u"Bookmarks", u"Lesezeichen", u"Marcadores"},
    {u"Закрыть Velum", u"Exit Velum", u"Velum beenden", u"Cerrar Velum"},
    {u"Дополнительно", u"More", u"Weitere", u"Más"},
    {u"Закрыть новую вкладку", u"Close the new tab", u"Neuen Tab schließen",
     u"Cerrar la pestaña nueva"},
    // The window with a video.
    {u"Громкость", u"Volume", u"Lautstärke", u"Volumen"},
    {u"Скорость", u"Speed", u"Geschwindigkeit", u"Velocidad"},
    {u"Обычная", u"Normal", u"Normal", u"Normal"},
    {u"На весь экран", u"Full screen", u"Vollbild", u"Pantalla completa"},
    {u"Выйти из полноэкранного режима", u"Exit full screen",
     u"Vollbild beenden", u"Salir de pantalla completa"},
    // Downloads.
    {u"Загрузки", u"Downloads", u"Downloads", u"Descargas"},
    {u"Открыть папку", u"Open folder", u"Ordner öffnen", u"Abrir carpeta"},
    {u"Все загрузки", u"All downloads", u"Alle Downloads",
     u"Todas las descargas"},
    {u"Скрыть загруженные", u"Hide finished", u"Fertige ausblenden",
     u"Ocultar completadas"},
    {u"Открыть", u"Open", u"Öffnen", u"Abrir"},
    {u"Показать в папке", u"Show in folder", u"Im Ordner anzeigen",
     u"Mostrar en la carpeta"},
    {u"Файл проверяет антивирус. Пропустить",
     u"The antivirus is checking the file. Skip",
     u"Der Virenschutz prüft die Datei. Überspringen",
     u"El antivirus está analizando el archivo. Omitir"},
    {u"Убрать из списка", u"Remove from list", u"Aus der Liste entfernen",
     u"Quitar de la lista"},
    {u"Другие действия", u"More actions", u"Weitere Aktionen",
     u"Más acciones"},
    {u"Проверять скачанные файлы антивирусом",
     u"Check downloaded files with the antivirus",
     u"Heruntergeladene Dateien mit dem Virenschutz prüfen",
     u"Analizar los archivos descargados con el antivirus"},
    {u"Без проверки файл открывается сразу. Защита Windows продолжит работать "
     u"сама.",
     u"Without the check a file opens at once. Windows protection keeps "
     u"working on its own.",
     u"Ohne Prüfung wird die Datei sofort geöffnet. Der Windows-Schutz "
     u"arbeitet weiterhin selbst.",
     u"Sin el análisis, el archivo se abre al instante. La protección de "
     u"Windows sigue funcionando por su cuenta."},
    // Translation in the context menu.
    {u"Русский", u"Russian", u"Russisch", u"Ruso"},
    {u"Английский", u"English", u"Englisch", u"Inglés"},
    {u"Сербский (латиница)", u"Serbian (Latin)", u"Serbisch (lateinisch)",
     u"Serbio (latino)"},
    {u"Сербский (кириллица)", u"Serbian (Cyrillic)", u"Serbisch (kyrillisch)",
     u"Serbio (cirílico)"},
    {u"Немецкий", u"German", u"Deutsch", u"Alemán"},
    {u"Французский", u"French", u"Französisch", u"Francés"},
    {u"Испанский", u"Spanish", u"Spanisch", u"Español"},
    {u"Итальянский", u"Italian", u"Italienisch", u"Italiano"},
    {u"Турецкий", u"Turkish", u"Türkisch", u"Turco"},
    {u"Китайский", u"Chinese", u"Chinesisch", u"Chino"},
    {u"Перевод", u"Translation", u"Übersetzung", u"Traducción"},
    {u"Перевожу…", u"Translating…", u"Wird übersetzt…", u"Traduciendo…"},
    {u"Копировать перевод", u"Copy translation", u"Übersetzung kopieren",
     u"Copiar traducción"},
    {u"Перевести на другой язык", u"Translate into another language",
     u"In eine andere Sprache übersetzen", u"Traducir a otro idioma"},
    {u"Перевод не получен", u"No translation received",
     u"Keine Übersetzung erhalten", u"No se recibió la traducción"},
    // Updates on the page about the browser.
    {u"Проверить обновления", u"Check for updates", u"Nach Updates suchen",
     u"Buscar actualizaciones"},
    {u"Установить", u"Install", u"Installieren", u"Instalar"},
    {u"Страницы и документы", u"Pages and documents", u"Seiten und Dokumente",
     u"Páginas y documentos"},
    {u"QR-коды, вставка и картинки", u"QR codes, pasting and pictures",
     u"QR-Codes, Einfügen und Bilder", u"Códigos QR, pegado e imágenes"},
    {u"Перенос и синхронизация", u"Import and sync",
     u"Übernahme und Synchronisierung", u"Importación y sincronización"},
    {u"Профиль и синхронизация", u"Profile and sync",
     u"Profil und Synchronisierung", u"Perfil y sincronización"},
    {u"Языки и перевод", u"Languages and translation",
     u"Sprachen und Übersetzung", u"Idiomas y traducción"},
    {u"Язык Velum", u"Velum language", u"Sprache von Velum",
     u"Idioma de Velum"},
    {u"Язык меню, настроек и подсказок", u"Language of menus and settings",
     u"Sprache der Menüs und Einstellungen",
     u"Idioma de los menús y la configuración"},
    {u"Целиком переведены русский, английский, немецкий и испанский. На "
     u"других языках функции Velum будут на английском.",
     u"English, German, Spanish and Russian are complete. In other languages "
     u"the features of Velum are in English.",
     u"Vollständig übersetzt sind Deutsch, Englisch, Spanisch und Russisch. "
     u"In anderen Sprachen erscheinen die Velum-Funktionen auf Englisch.",
     u"El español, el inglés, el alemán y el ruso están completos. En otros "
     u"idiomas las funciones de Velum aparecen en inglés."},
    {u"Как в Windows", u"Same as Windows", u"Wie Windows",
     u"Como en Windows"},
    {u"Прозрачное окно и меню", u"See-through window and menus",
     u"Durchscheinende Fenster und Menüs",
     u"Ventana y menús translúcidos"},
    {u"За вкладками, адресной строкой и меню видно то, что под ними. Изменится "
     u"после перезапуска, вкладки восстановятся.",
     u"Tabs, the address bar and menus let through what is behind them. Changes "
     u"after a restart, and your tabs come back.",
     u"Tabs, Adressleiste und Menüs lassen durchscheinen, was dahinter liegt. "
     u"Ändert sich nach einem Neustart, Ihre Tabs werden wiederhergestellt.",
     u"Las pestañas, la barra de direcciones y los menús dejan ver lo que hay "
     u"detrás. Cambia al reiniciar y las pestañas se recuperan."},
    {u"Выключена", u"Off", u"Aus", u"Desactivada"},
    {u"Обычная", u"Regular", u"Normal", u"Normal"},
    {u"Усиленная", u"Stronger", u"Stärker", u"Más intensa"},
    {u"Прозрачности не видно: в Windows выключены эффекты прозрачности "
     u"(«Персонализация», «Цвета»).",
     u"Nothing shows through because transparency effects are off in Windows "
     u"(Personalization, Colors).",
     u"Nichts scheint durch, weil die Transparenzeffekte in Windows aus sind "
     u"(Personalisierung, Farben).",
     u"No se ve nada detrás porque los efectos de transparencia están "
     u"desactivados en Windows (Personalización, Colores)."},
    {u"Прозрачность окна сильно загружает видеокарту. Без неё Velum может "
     u"работать быстрее.",
     u"The see-through window takes a lot of the graphics card. Velum may run "
     u"faster without it.",
     u"Das durchscheinende Fenster belastet die Grafikkarte stark. Ohne diesen "
     u"Effekt läuft Velum eventuell schneller.",
     u"La ventana translúcida carga mucho la tarjeta gráfica. Velum puede ir "
     u"más rápido sin ella."},
    {u"Отключить и перезапустить", u"Turn off and restart",
     u"Ausschalten und neu starten", u"Desactivar y reiniciar"},
    {u"Оставить", u"Keep it", u"Behalten", u"Mantener"},
    {u"Обновлять автоматически", u"Update automatically",
     u"Automatisch aktualisieren", u"Actualizar automáticamente"},
    {u"Velum сам находит новые версии на GitHub и проверяет их подпись. Новая "
     u"версия включается после перезапуска, вкладки восстановятся.",
     u"Velum finds new versions on GitHub and checks their signature. A new "
     u"version starts working after a restart, and your tabs come back.",
     u"Velum findet neue Versionen auf GitHub und prüft ihre Signatur. Eine "
     u"neue Version ist nach einem Neustart aktiv, Ihre Tabs werden "
     u"wiederhergestellt.",
     u"Velum busca versiones nuevas en GitHub y comprueba su firma. La nueva "
     u"versión se activa al reiniciar y las pestañas se recuperan."},
    {u"Вышла новая версия: ", u"A new version is out: ",
     u"Eine neue Version ist da: ", u"Hay una versión nueva: "},
    {u"Скачать с GitHub", u"Download from GitHub", u"Von GitHub herunterladen",
     u"Descargar de GitHub"},
    {u"Не удалось связаться с GitHub. Проверьте интернет и попробуйте ещё раз.",
     u"Could not reach GitHub. Check your connection and try again.",
     u"GitHub ist nicht erreichbar. Prüfen Sie die Internetverbindung und "
     u"versuchen Sie es erneut.",
     u"No se pudo conectar con GitHub. Comprueba tu conexión e inténtalo de "
     u"nuevo."},
    {u"Подпись обновления не подошла, поэтому Velum его не установил. "
     u"Попробуйте позже.",
     u"The signature of the update is wrong, so Velum did not install it. Try "
     u"again later.",
     u"Die Signatur des Updates stimmt nicht, deshalb hat Velum es nicht "
     u"installiert. Versuchen Sie es später erneut.",
     u"La firma de la actualización no es válida, así que Velum no la instaló. "
     u"Inténtalo más tarde."},
    {u"Файл обновления скачался с ошибкой. Попробуйте ещё раз.",
     u"The update was downloaded with an error. Try again.",
     u"Das Update wurde fehlerhaft heruntergeladen. Versuchen Sie es erneut.",
     u"La actualización se descargó con errores. Inténtalo de nuevo."},
    {u"Не удалось сохранить обновление. Проверьте, есть ли место на диске.",
     u"Could not save the update. Check that there is free space on the disk.",
     u"Das Update konnte nicht gespeichert werden. Prüfen Sie den freien "
     u"Speicherplatz.",
     u"No se pudo guardar la actualización. Comprueba si hay espacio en el "
     u"disco."},
    {u"Обновление скачано, но не установилось. Попробуйте ещё раз или скачайте "
     u"установщик.",
     u"The update was downloaded but not installed. Try again or download the "
     u"installer.",
     u"Das Update wurde heruntergeladen, aber nicht installiert. Versuchen Sie "
     u"es erneut oder laden Sie das Installationsprogramm herunter.",
     u"La actualización se descargó, pero no se instaló. Inténtalo de nuevo o "
     u"descarga el instalador."},
};

bool IsLanguage(std::string_view language) {
  const std::string locale = base::i18n::GetConfiguredLocale();
  return base::StartsWith(locale, language) &&
         (locale.size() == language.size() || locale[language.size()] == '-' ||
          locale[language.size()] == '_');
}

}  // namespace

std::u16string Text(std::u16string_view russian) {
  const auto entry = std::ranges::find(kEntries, russian, &Entry::russian);
  DCHECK(entry != std::end(kEntries)) << base::UTF16ToUTF8(russian);
  if (entry == std::end(kEntries) || IsLanguage("ru")) {
    return std::u16string(russian);
  }
  return std::u16string(IsLanguage("de")   ? entry->german
                        : IsLanguage("es") ? entry->spanish
                                           : entry->english);
}

bool HasTexts() {
  return IsLanguage("ru") || IsLanguage("en") || IsLanguage("de") ||
         IsLanguage("es");
}

}  // namespace vela
