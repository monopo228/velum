// Part of Vela.

#include "vela/import/browser_data.h"

#include <algorithm>
#include <map>
#include <set>
#include <utility>

#include "base/base64.h"
#include "base/base_paths_win.h"
#include "base/command_line.h"
#include "base/containers/span.h"
#include "base/files/file_enumerator.h"
#include "base/files/file_path.h"
#include "base/files/file_util.h"
#include "base/files/scoped_temp_dir.h"
#include "base/json/json_reader.h"
#include "base/path_service.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "sql/database.h"
#include "sql/statement.h"
#include "url/gurl.h"

namespace vela {

namespace {

// For tests: a folder instead of the real application data, so that they never
// look at the browsers of the one who runs them.
constexpr char kTestRoot[] = "velum-import-root";

constexpr size_t kLargestText = 64 * 1024 * 1024;
constexpr size_t kLargestIcon = 64 * 1024;
constexpr int kMostPages = 100000;
// Chromium forgets history after this time anyway.
constexpr base::TimeDelta kHistoryAge = base::Days(90);

struct Browser {
  const char* id;
  const char* name;
  bool roaming;
  const wchar_t* folder;
};

// Yandex Browser comes first: it is what Velum is mostly chosen instead of.
constexpr Browser kBrowsers[] = {
    {"yandex", "Яндекс Браузер", false, L"Yandex\\YandexBrowser\\User Data"},
    {"chrome", "Google Chrome", false, L"Google\\Chrome\\User Data"},
    {"edge", "Microsoft Edge", false, L"Microsoft\\Edge\\User Data"},
    {"opera", "Opera", true, L"Opera Software\\Opera Stable"},
    {"opera-gx", "Opera GX", true, L"Opera Software\\Opera GX Stable"},
    {"brave", "Brave", false, L"BraveSoftware\\Brave-Browser\\User Data"},
    {"vivaldi", "Vivaldi", false, L"Vivaldi\\User Data"},
    {"chromium", "Chromium", false, L"Chromium\\User Data"},
};

base::FilePath FolderOf(const Browser& browser) {
  const base::CommandLine& line = *base::CommandLine::ForCurrentProcess();
  if (line.HasSwitch(kTestRoot)) {
    return line.GetSwitchValuePath(kTestRoot).Append(browser.folder);
  }
  base::FilePath root;
  if (!base::PathService::Get(browser.roaming ? base::DIR_ROAMING_APP_DATA
                                              : base::DIR_LOCAL_APP_DATA,
                              &root)) {
    return base::FilePath();
  }
  return root.Append(browser.folder);
}

std::optional<base::DictValue> ReadJson(const base::FilePath& file) {
  std::string text;
  if (!base::ReadFileToStringWithMaxSize(file, &text, kLargestText)) {
    return std::nullopt;
  }
  return base::JSONReader::ReadDict(text, base::JSON_PARSE_CHROMIUM_EXTENSIONS);
}

// Older versions of Opera keep the only profile in the folder itself.
constexpr char kRootProfile[] = ".";

base::FilePath ProfileFolder(const base::FilePath& data,
                             std::string_view profile) {
  return profile == kRootProfile ? data
                                 : data.Append(base::UTF8ToWide(profile));
}

bool HasData(const base::FilePath& folder) {
  return base::PathExists(folder.AppendASCII("History")) ||
         base::PathExists(folder.AppendASCII("Bookmarks")) ||
         base::PathExists(folder.AppendASCII("AccountBookmarks"));
}

// Names of the folders with profiles.
std::vector<std::string> ProfilesIn(const base::FilePath& data) {
  std::vector<std::string> found;
  base::FileEnumerator folders(data, /*recursive=*/false,
                               base::FileEnumerator::DIRECTORIES);
  for (base::FilePath folder = folders.Next(); !folder.empty();
       folder = folders.Next()) {
    const std::string name = base::WideToUTF8(folder.BaseName().value());
    if ((name == "Default" || base::StartsWith(name, "Profile ")) &&
        HasData(folder)) {
      found.push_back(name);
    }
  }
  std::ranges::sort(found);
  if (found.empty() && HasData(data)) {
    found.push_back(kRootProfile);
  }
  return found;
}

// Only a profile that was found: the name must not lead anywhere else.
base::FilePath FindProfile(std::string_view browser, std::string_view profile) {
  for (const Browser& each : kBrowsers) {
    if (browser == each.id) {
      const base::FilePath data = FolderOf(each);
      if (!data.empty() && std::ranges::contains(ProfilesIn(data), profile)) {
        return ProfileFolder(data, profile);
      }
    }
  }
  return base::FilePath();
}

// The links that the user has put on the new tab page of Chrome.
base::ListValue QuickLinks(const base::FilePath& folder) {
  base::ListValue links;
  const std::optional<base::DictValue> settings =
      ReadJson(folder.AppendASCII("Preferences"));
  const base::ListValue* list =
      settings ? settings->FindListByDottedPath("custom_links.list") : nullptr;
  if (!list) {
    return links;
  }
  for (const base::Value& each : *list) {
    const std::string* url =
        each.is_dict() ? each.GetDict().FindString("url") : nullptr;
    if (!url || !GURL(*url).SchemeIsHTTPOrHTTPS()) {
      continue;
    }
    const std::string* title = each.GetDict().FindString("title");
    links.Append(base::DictValue().Set("url", *url).Set(
        "title", title ? *title : std::string()));
  }
  return links;
}

// The browser may be running and writing, so a copy is opened, together with
// the journals that complete it.
bool CopyDatabase(const base::FilePath& from, const base::FilePath& to) {
  if (!base::CopyFile(from, to)) {
    return false;
  }
  for (const wchar_t* suffix : {L"-journal", L"-wal"}) {
    const base::FilePath journal(from.value() + suffix);
    if (base::PathExists(journal) &&
        !base::CopyFile(journal, base::FilePath(to.value() + suffix))) {
      return false;
    }
  }
  return true;
}

// The tag is only a name for statistics, and those are not collected.
constexpr sql::Database::Tag kTag{"FirefoxImporter"};

bool OpenCopy(const base::FilePath& from,
              const base::FilePath& folder,
              const char* probe,
              sql::Database& db) {
  // The copy is torn if the browser was writing at that very moment.
  for (int attempt = 0; attempt < 3; ++attempt) {
    const base::FilePath copy =
        folder.Append(from.BaseName()).AddExtensionASCII(
            std::string(1, static_cast<char>('0' + attempt)));
    if (CopyDatabase(from, copy) && db.Open(copy)) {
      sql::Statement check(db.GetUniqueStatement("PRAGMA quick_check"));
      if (check.is_valid() && check.Step() && check.ColumnString(0) == "ok" &&
          db.IsSQLValid(base::cstring_view(probe))) {
        return true;
      }
    }
    db.Close();
  }
  return false;
}

favicon_base::FaviconUsageDataList ReadIcons(
    const base::FilePath& from,
    const base::FilePath& folder,
    const std::set<std::string>& pages) {
  constexpr char kIcons[] =
      "SELECT icon_id,image_data FROM favicon_bitmaps WHERE width<=32 "
      "ORDER BY icon_id,width";
  favicon_base::FaviconUsageDataList icons;
  sql::Database db(kTag);
  if (!OpenCopy(from, folder, kIcons, db)) {
    return icons;
  }
  std::map<int64_t, favicon_base::FaviconUsageData> found;
  sql::Statement uses(db.GetUniqueStatement(
      "SELECT m.icon_id,m.page_url,f.url FROM icon_mapping m "
      "JOIN favicons f ON f.id=m.icon_id"));
  while (uses.Step()) {
    const std::string page = uses.ColumnString(1);
    if (!pages.contains(page)) {
      continue;
    }
    favicon_base::FaviconUsageData& icon = found[uses.ColumnInt64(0)];
    icon.favicon_url = GURL(uses.ColumnString(2));
    icon.urls.insert(GURL(page));
  }
  sql::Statement images(db.GetUniqueStatement(kIcons));
  constexpr uint8_t kPng[] = {0x89, 'P', 'N', 'G'};
  while (images.Step()) {
    const auto icon = found.find(images.ColumnInt64(0));
    if (icon == found.end()) {
      continue;
    }
    // The last one is the largest.
    const base::span<const uint8_t> image = images.ColumnBlob(1);
    if (image.size() > sizeof(kPng) && image.size() <= kLargestIcon &&
        image.first<sizeof(kPng)>() == base::span(kPng)) {
      icon->second.png_data.assign(image.begin(), image.end());
    }
  }
  for (auto& [id, icon] : found) {
    if (icon.favicon_url.is_valid() && !icon.png_data.empty()) {
      icons.push_back(std::move(icon));
    }
  }
  return icons;
}

}  // namespace

BrowserHistory::BrowserHistory() = default;
BrowserHistory::BrowserHistory(BrowserHistory&&) = default;
BrowserHistory& BrowserHistory::operator=(BrowserHistory&&) = default;
BrowserHistory::~BrowserHistory() = default;

base::ListValue FindBrowsers() {
  base::ListValue browsers;
  for (const Browser& browser : kBrowsers) {
    const base::FilePath data = FolderOf(browser);
    if (data.empty() || !base::DirectoryExists(data)) {
      continue;
    }
    const std::optional<base::DictValue> state =
        ReadJson(data.AppendASCII("Local State"));
    const base::DictValue* names =
        state ? state->FindDictByDottedPath("profile.info_cache") : nullptr;
    base::ListValue profiles;
    for (const std::string& id : ProfilesIn(data)) {
      const base::FilePath folder = ProfileFolder(data, id);
      // Not a dotted path: a folder may be called anything.
      const base::DictValue* info = names ? names->FindDict(id) : nullptr;
      const std::string* name = info ? info->FindString("name") : nullptr;
      profiles.Append(
          base::DictValue()
              .Set("id", id)
              .Set("name", name ? *name : std::string())
              .Set("bookmarks",
                   base::PathExists(folder.AppendASCII("Bookmarks")) ||
                       base::PathExists(folder.AppendASCII("AccountBookmarks")))
              .Set("history", base::PathExists(folder.AppendASCII("History")))
              .Set("tiles", base::PathExists(folder.AppendASCII("Tablo")) ||
                                !QuickLinks(folder).empty()));
    }
    if (!profiles.empty()) {
      browsers.Append(base::DictValue()
                          .Set("browser", browser.id)
                          .Set("name", browser.name)
                          .Set("profiles", std::move(profiles)));
    }
  }
  return browsers;
}

std::optional<base::DictValue> ReadBrowser(std::string_view browser,
                                           std::string_view profile) {
  const base::FilePath folder = FindProfile(browser, profile);
  if (folder.empty()) {
    return std::nullopt;
  }
  base::ListValue bookmarks;
  // Chrome keeps the bookmarks of a signed in account apart.
  for (const char* name : {"Bookmarks", "AccountBookmarks"}) {
    std::string text;
    if (base::ReadFileToStringWithMaxSize(folder.AppendASCII(name), &text,
                                          kLargestText) &&
        base::IsStringUTF8(text)) {
      bookmarks.Append(std::move(text));
    }
  }
  std::string tablo;
  if (!base::ReadFileToStringWithMaxSize(folder.AppendASCII("Tablo"), &tablo,
                                         kLargestText)) {
    tablo.clear();
  }
  return base::DictValue()
      .Set("bookmarks", std::move(bookmarks))
      .Set("tablo", base::Base64Encode(tablo))
      .Set("links", QuickLinks(folder));
}

std::optional<BrowserHistory> ReadHistory(
    std::string_view browser,
    std::string_view profile,
    base::Time since,
    const std::vector<std::string>& bookmarks) {
  constexpr char kPages[] =
      "SELECT url,title,visit_count,typed_count,last_visit_time FROM urls "
      "WHERE hidden=0 AND last_visit_time>? ORDER BY last_visit_time DESC "
      "LIMIT ?";
  const base::FilePath folder = FindProfile(browser, profile);
  base::ScopedTempDir copies;
  sql::Database db(kTag);
  if (folder.empty() || !copies.CreateUniqueTempDir() ||
      !OpenCopy(folder.AppendASCII("History"), copies.GetPath(), kPages, db)) {
    return std::nullopt;
  }
  const base::Time now = base::Time::Now();
  BrowserHistory result;
  std::set<std::string> wanted(bookmarks.begin(), bookmarks.end());
  sql::Statement rows(db.GetUniqueStatement(kPages));
  rows.BindInt64(0, std::max(since, now - kHistoryAge)
                        .ToDeltaSinceWindowsEpoch()
                        .InMicroseconds());
  rows.BindInt(1, kMostPages);
  while (rows.Step()) {
    const std::string address = rows.ColumnString(0);
    const GURL url(address);
    const base::Time last = base::Time::FromDeltaSinceWindowsEpoch(
        base::Microseconds(rows.ColumnInt64(4)));
    if (!url.is_valid() || !url.SchemeIsHTTPOrHTTPS() || last > now) {
      continue;
    }
    history::URLRow page(url);
    page.set_title(rows.ColumnString16(1));
    page.set_visit_count(std::max(1, rows.ColumnInt(2)));
    page.set_typed_count(std::max(0, rows.ColumnInt(3)));
    page.set_last_visit(last);
    result.pages.push_back(std::move(page));
    wanted.insert(address);
  }
  if (!rows.Succeeded()) {
    return std::nullopt;
  }
  result.icons = ReadIcons(folder.AppendASCII("Favicons"), copies.GetPath(),
                           wanted);
  return result;
}

}  // namespace vela
