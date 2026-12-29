// Part of Vela.

#include "vela/browser/site_root_url.h"

namespace vela {

GURL GetSiteRootUrl(const GURL& url) {
  if (!url.is_valid() || !url.SchemeIsHTTPOrHTTPS()) {
    return GURL();
  }
  GURL::Replacements strip;
  strip.ClearUsername();
  strip.ClearPassword();
  strip.SetPathStr("/");
  strip.ClearQuery();
  strip.ClearRef();
  return url.ReplaceComponents(strip);
}

}  // namespace vela
