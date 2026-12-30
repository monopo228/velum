// Part of Vela.

#ifndef VELA_SELECTION_OPTIONS_H_
#define VELA_SELECTION_OPTIONS_H_

#include <string>
#include <vector>

#include "base/values.h"
#include "url/gurl.h"
#include "vela/selection/recognizer.h"

class PrefRegistrySimple;
class PrefService;

namespace vela::selection {

// What the user chose in the settings. An empty value means "by the settings
// of Windows".
struct Options {
  Options();
  Options(const Options&);
  ~Options();

  bool enabled = true;
  Context context;                      // Which kinds, the region, the units.
  std::vector<std::string> currencies;  // The first is the main one.
  std::string map;                      // "google", "osm", "yandex", "bing".
};

void RegisterPrefs(PrefRegistrySimple* registry);
Options ReadOptions(const PrefService& prefs);

// For the page of settings. `Save` takes only what it knows.
base::DictValue DescribeOptions(const PrefService& prefs);
void SaveOptions(PrefService& prefs, const base::DictValue& changes);

// The page of a map with an address or with "44.812,20.461".
GURL MapAddress(const std::string& service, const std::string& place);

}  // namespace vela::selection

#endif  // VELA_SELECTION_OPTIONS_H_
