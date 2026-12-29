// Part of Vela.

#ifndef VELA_BROWSER_FEATURE_DEFAULTS_H_
#define VELA_BROWSER_FEATURE_DEFAULTS_H_

#include <vector>

#include "base/feature_list.h"

namespace vela {

// Appends Vela's defaults for Chromium features. --enable-features,
// --disable-features and chrome://flags still take precedence. Features are
// referenced as symbols on purpose: when upstream removes one, the build fails
// here instead of the behaviour changing silently.
std::vector<base::FeatureList::FeatureOverrideInfo> AddFeatureDefaults(
    std::vector<base::FeatureList::FeatureOverrideInfo> overrides);

}  // namespace vela

#endif  // VELA_BROWSER_FEATURE_DEFAULTS_H_
