// Part of Vela.

#include "vela/browser/quick_button.h"

#include <optional>
#include <vector>

#include "base/base64.h"
#include "base/strings/utf_string_conversions.h"
#include "base/values.h"
#include "components/prefs/pref_registry_simple.h"
#include "components/prefs/pref_service.h"
#include "skia/ext/image_operations.h"
#include "ui/gfx/codec/png_codec.h"
#include "ui/gfx/geometry/size.h"
#include "ui/gfx/image/image_skia_operations.h"

namespace vela {

void RegisterQuickButtonPrefs(PrefRegistrySimple* registry) {
  registry->RegisterDictionaryPref(kQuickButtonPref);
}

QuickButtonLook GetQuickButtonLook(const PrefService& prefs,
                                   const std::string& home_page,
                                   int icon_size) {
  const base::DictValue& stored = prefs.GetDict(kQuickButtonPref);
  const std::string* url = stored.FindString("url");
  const std::string* png = stored.FindString("png");
  if (!url || *url != home_page || !png) {
    return {};
  }
  std::optional<std::vector<uint8_t>> bytes = base::Base64Decode(*png);
  if (!bytes) {
    return {};
  }
  const SkBitmap bitmap = gfx::PNGCodec::Decode(*bytes);
  if (bitmap.isNull()) {
    return {};
  }
  QuickButtonLook look;
  look.icon = gfx::ImageSkiaOperations::CreateResizedImage(
      gfx::ImageSkia::CreateFrom1xBitmap(bitmap),
      skia::ImageOperations::RESIZE_BEST, gfx::Size(icon_size, icon_size));
  if (const std::string* title = stored.FindString("title")) {
    look.title = base::UTF8ToUTF16(*title);
  }
  return look;
}

}  // namespace vela
