// Part of Vela.

#include "vela/extensions/core_events.h"

#include <memory>
#include <utility>

#include "base/memory/scoped_refptr.h"
#include "content/public/browser/browser_context.h"
#include "extensions/browser/event_router.h"
#include "extensions/common/event_args.h"
#include "vela/extensions/core_extension.h"

namespace vela {

void DispatchToCore(content::BrowserContext* context,
                    const char* event,
                    base::ListValue args) {
  extensions::EventRouter::Get(context)->DispatchEventToExtension(
      kCoreExtensionId,
      std::make_unique<extensions::Event>(
          extensions::events::UNKNOWN, event,
          base::MakeRefCounted<extensions::EventArgs>(std::move(args)),
          context));
}

}  // namespace vela
