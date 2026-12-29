// Part of Vela.

#ifndef VELA_EXTENSIONS_CORE_EVENTS_H_
#define VELA_EXTENSIONS_CORE_EVENTS_H_

#include "base/values.h"

namespace content {
class BrowserContext;
}

namespace vela {

inline constexpr char kTranslationRequested[] =
    "velaPrivate.onTranslationRequested";
inline constexpr char kTranslationSelected[] =
    "velaPrivate.onTranslationSelected";
inline constexpr char kPageTranslationRequested[] =
    "velaPrivate.onPageTranslationRequested";
inline constexpr char kMediaProgress[] = "velaPrivate.onMediaProgress";

// Sends an event of chrome.velaPrivate to the Vela Core extension.
void DispatchToCore(content::BrowserContext* context,
                    const char* event,
                    base::ListValue args);

}  // namespace vela

#endif  // VELA_EXTENSIONS_CORE_EVENTS_H_
