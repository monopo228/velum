// Part of Vela.

#include "vela/selection/options.h"

#include <windows.h>

#include <algorithm>
#include <array>
#include <string_view>

#include "base/strings/escape.h"
#include "base/strings/strcat.h"
#include "base/strings/string_split.h"
#include "base/strings/utf_string_conversions.h"
#include "components/prefs/pref_registry_simple.h"
#include "components/prefs/pref_service.h"
#include "components/prefs/scoped_user_pref_update.h"

namespace vela::selection {
namespace {

constexpr char kOptionsPref[] = "vela.selection_options";
constexpr const char* kSwitches[] = {"enabled", "money",    "units", "math",
                                     "time",    "contacts", "script"};
constexpr const char* kCurrencies[] = {"main", "second", "third"};
constexpr std::string_view kSystems[] = {"", "metric", "imperial"};
constexpr std::string_view kMaps[] = {"google", "osm", "yandex", "bing"};

// The country chosen in Windows, not the language: "RS".
std::string RegionOfWindows() {
  std::array<wchar_t, 16> name = {};
  const int length = ::GetUserDefaultGeoName(name.data(), name.size());
  // Some places have numbers instead of letters.
  return length == 3 ? base::WideToUTF8(name.data()) : std::string();
}

bool IsWindowsMetric() {
  DWORD american = 0;
  ::GetLocaleInfoEx(LOCALE_NAME_USER_DEFAULT,
                    LOCALE_IMEASURE | LOCALE_RETURN_NUMBER,
                    reinterpret_cast<wchar_t*>(&american),
                    sizeof(american) / sizeof(wchar_t));
  return american != 1;
}

std::string StringIn(const base::DictValue& stored, const char* key) {
  const std::string* value = stored.FindString(key);
  return value ? *value : std::string();
}

}  // namespace

Options::Options() = default;
Options::Options(const Options&) = default;
Options::~Options() = default;

void RegisterPrefs(PrefRegistrySimple* registry) {
  registry->RegisterDictionaryPref(kOptionsPref);
}

Options ReadOptions(const PrefService& prefs) {
  const base::DictValue& stored = prefs.GetDict(kOptionsPref);
  const auto is_on = [&](const char* key) {
    return stored.FindBool(key).value_or(true);
  };
  Options options;
  options.enabled = is_on("enabled");
  Context& context = options.context;
  context.money = is_on("money");
  context.units = is_on("units");
  context.math = is_on("math");
  context.time = is_on("time");
  context.contacts = is_on("contacts");
  context.script = is_on("script");
  if (const std::string region = RegionOfWindows(); !region.empty()) {
    context.region = region;
  }
  const std::string system = StringIn(stored, "system");
  context.metric = system.empty() ? IsWindowsMetric() : system == "metric";

  std::string main = StringIn(stored, "main");
  if (main.empty()) {
    main = CurrencyOfRegion(context.region);
  }
  options.currencies.push_back(main);
  // Without a choice: the euro and the dollar.
  for (std::string code :
       {StringIn(stored, "second"), StringIn(stored, "third"),
        std::string("EUR"), std::string("USD")}) {
    if (!code.empty() && options.currencies.size() < 3 &&
        !std::ranges::contains(options.currencies, code)) {
      options.currencies.push_back(code);
    }
  }
  const std::string map = StringIn(stored, "map");
  options.map = map.empty() ? "google" : map;
  return options;
}

base::DictValue DescribeOptions(const PrefService& prefs) {
  const Options options = ReadOptions(prefs);
  base::DictValue state = prefs.GetDict(kOptionsPref).Clone();
  for (const char* key : kSwitches) {
    state.Set(key, state.FindBool(key).value_or(true));
  }
  for (const char* key : kCurrencies) {
    state.Set(key, StringIn(state, key));
  }
  state.Set("system", StringIn(state, "system"));
  state.Set("map", options.map);
  // What "by the settings of Windows" means here.
  state.Set("usualCurrency", CurrencyOfRegion(options.context.region));
  state.Set("usualMetric", IsWindowsMetric());
  base::ListValue known;
  for (const std::string& code : KnownCurrencies()) {
    known.Append(code);
  }
  state.Set("currencies", std::move(known));
  return state;
}

void SaveOptions(PrefService& prefs, const base::DictValue& changes) {
  ScopedDictPrefUpdate stored(&prefs, kOptionsPref);
  for (const char* key : kSwitches) {
    if (const std::optional<bool> value = changes.FindBool(key)) {
      stored->Set(key, *value);
    }
  }
  for (const char* key : kCurrencies) {
    if (const std::string* value = changes.FindString(key);
        value &&
        (value->empty() || std::ranges::contains(KnownCurrencies(), *value))) {
      stored->Set(key, *value);
    }
  }
  if (const std::string* value = changes.FindString("system");
      value && std::ranges::contains(kSystems, *value)) {
    stored->Set("system", *value);
  }
  if (const std::string* value = changes.FindString("map");
      value && std::ranges::contains(kMaps, *value)) {
    stored->Set("map", *value);
  }
}

GURL MapAddress(const std::string& service, const std::string& place) {
  const std::string query = base::EscapeQueryParamValue(place, true);
  if (service == "osm") {
    const std::vector<std::string> point = base::SplitString(
        place, ",", base::TRIM_WHITESPACE, base::SPLIT_WANT_ALL);
    if (point.size() == 2 &&
        place.find_first_not_of("0123456789.,-") == std::string::npos) {
      return GURL(base::StrCat(
          {"https://www.openstreetmap.org/?mlat=", point[0], "&mlon=", point[1],
           "#map=17/", point[0], "/", point[1]}));
    }
    return GURL("https://www.openstreetmap.org/search?query=" + query);
  }
  if (service == "yandex") {
    return GURL("https://yandex.com/maps/?text=" + query);
  }
  if (service == "bing") {
    return GURL("https://www.bing.com/maps?q=" + query);
  }
  return GURL("https://www.google.com/maps/search/?api=1&query=" + query);
}

}  // namespace vela::selection
