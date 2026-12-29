// Part of Vela.

#ifndef VELA_UI_DOWNLOAD_LIST_H_
#define VELA_UI_DOWNLOAD_LIST_H_

namespace vela {

// Time preference: finished downloads older than this stay out of the list
// behind the toolbar button. They remain on the downloads page.
inline constexpr char kDownloadsHiddenBeforePref[] =
    "vela.downloads.hidden_before";

// Boolean preference: whether a finished download waits for the antivirus.
inline constexpr char kCheckDownloadsPref[] = "vela.downloads.antivirus_check";

inline constexpr char16_t kDownloadsTitle[] = u"Загрузки";
inline constexpr char16_t kOpenDownloadsFolder[] = u"Открыть папку";
inline constexpr char16_t kAllDownloads[] = u"Все загрузки";
inline constexpr char16_t kHideFinishedDownloads[] = u"Скрыть загруженные";
inline constexpr char16_t kOpenDownload[] = u"Открыть";
inline constexpr char16_t kShowDownloadInFolder[] = u"Показать в папке";
inline constexpr char16_t kSkipFileCheck[] =
    u"Файл проверяет антивирус. Пропустить";
inline constexpr char16_t kRemoveDownload[] = u"Убрать из списка";
inline constexpr char16_t kMoreDownloadActions[] = u"Другие действия";

}  // namespace vela

#endif  // VELA_UI_DOWNLOAD_LIST_H_
