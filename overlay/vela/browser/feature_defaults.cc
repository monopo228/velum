// Part of Vela.

#include "vela/browser/feature_defaults.h"

#include <functional>
#include <utility>

#include "components/lens/lens_features.h"
#include "components/search/ntp_features.h"
#include "media/base/media_switches.h"
#include "third_party/blink/public/common/features_generated.h"

namespace vela {

std::vector<base::FeatureList::FeatureOverrideInfo> AddFeatureDefaults(
    std::vector<base::FeatureList::FeatureOverrideInfo> overrides) {
  // Video moves to a floating window when its tab is left, even if the site
  // did not ask for it.
  overrides.emplace_back(
      std::cref(blink::features::kBrowserInitiatedAutomaticPictureInPicture),
      base::FeatureList::OVERRIDE_ENABLE_FEATURE);
  // The sound icon of a tab is a button.
  overrides.emplace_back(std::cref(media::kEnableTabMuting),
                         base::FeatureList::OVERRIDE_ENABLE_FEATURE);
  // The start page is Vela's own; image search opens a tab instead of a panel.
  for (const base::Feature* feature :
       {&ntp_features::kNtpFooter, &lens::features::kLensOverlay}) {
    overrides.emplace_back(std::cref(*feature),
                           base::FeatureList::OVERRIDE_DISABLE_FEATURE);
  }
  return overrides;
}

}  // namespace vela
