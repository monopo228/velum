// Part of Vela.

#ifndef VELA_UPDATES_CHROMIUM_VERSION_H_
#define VELA_UPDATES_CHROMIUM_VERSION_H_

#include <string>

namespace vela {

// "Chromium 159.0.8154.113": what the browser is based on, without the number
// of our build that release.h describes.
std::string ChromiumVersion();

}  // namespace vela

#endif  // VELA_UPDATES_CHROMIUM_VERSION_H_
