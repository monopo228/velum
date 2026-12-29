// Part of Vela.

#ifndef VELA_IMPORT_BROWSER_DATA_H_
#define VELA_IMPORT_BROWSER_DATA_H_

#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "base/time/time.h"
#include "base/values.h"
#include "components/favicon_base/favicon_usage_data.h"
#include "components/history/core/browser/url_row.h"

// Reads bookmarks, history and quick links of other Chromium browsers. Their
// files are only copied and read. Passwords and cookies are not touched: other
// browsers lock them against other programs, people move them as a file. All
// functions work with the disk and must not run on the UI thread.
namespace vela {

// [{browser, name, profiles: [{id, name, bookmarks, history, tiles}]}], only
// what is on this computer.
base::ListValue FindBrowsers();

// {bookmarks: [text of a file], tablo: base64, links: [{url, title}]}. The
// files are taken apart in JavaScript. Null if there is no such profile.
std::optional<base::DictValue> ReadBrowser(std::string_view browser,
                                           std::string_view profile);

struct BrowserHistory {
  BrowserHistory();
  BrowserHistory(BrowserHistory&&);
  BrowserHistory& operator=(BrowserHistory&&);
  ~BrowserHistory();

  history::URLRows pages;
  favicon_base::FaviconUsageDataList icons;
};

// Pages visited after `since`, and icons for them and for `bookmarks`. Null if
// the history cannot be read, for example because the browser holds it.
std::optional<BrowserHistory> ReadHistory(
    std::string_view browser,
    std::string_view profile,
    base::Time since,
    const std::vector<std::string>& bookmarks);

}  // namespace vela

#endif  // VELA_IMPORT_BROWSER_DATA_H_
