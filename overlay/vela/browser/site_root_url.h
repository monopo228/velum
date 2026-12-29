// Part of Vela.

#ifndef VELA_BROWSER_SITE_ROOT_URL_H_
#define VELA_BROWSER_SITE_ROOT_URL_H_

#include "url/gurl.h"

namespace vela {

// Home page of the site that `url` belongs to: same scheme, host and port,
// without credentials, path, query or fragment. Returns an empty GURL when
// there is nowhere to go: not a web address, or already on the home page.
GURL GetSiteRootUrl(const GURL& url);

}  // namespace vela

#endif  // VELA_BROWSER_SITE_ROOT_URL_H_
