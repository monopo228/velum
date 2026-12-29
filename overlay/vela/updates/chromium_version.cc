// Part of Vela.

#include "vela/updates/chromium_version.h"

#include <cstdint>
#include <utility>
#include <vector>

#include "base/version.h"
#include "components/version_info/version_info.h"

namespace vela {

std::string ChromiumVersion() {
  std::vector<uint32_t> parts = version_info::GetVersion().components();
  // A plain Chromium number stays as it is, like in build_timestamp.py.
  if (parts.back() >= 1000) {
    parts.back() /= 100;
  }
  return "Chromium " + base::Version(std::move(parts)).GetString();
}

}  // namespace vela
