// Part of Vela.

#include "vela/extensions/translate_menu_observer.h"

#include <iterator>
#include <utility>

#include "base/functional/bind.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "base/values.h"
#include "components/renderer_context_menu/render_view_context_menu_proxy.h"
#include "content/public/browser/browser_context.h"
#include "content/public/browser/context_menu_params.h"
#include "extensions/browser/event_router.h"
#include "ui/base/clipboard/clipboard_buffer.h"
#include "ui/base/clipboard/scoped_clipboard_writer.h"
#include "vela/extensions/core_events.h"
#include "vela/extensions/core_extension.h"
#include "vela/extensions/selection_menu_observer.h"
#include "vela/text/text.h"

namespace vela {
namespace {

// All ids are unused in chrome/app/chrome_command_ids.h, and below 0xE000, the
// limit for menu commands on Windows.
constexpr int kLanguagesItem = 56902;
constexpr int kTranslateItem = 56903;
constexpr int kFirstLanguage = 56910;

struct Language {
  const char* code;  // As in modules/core/translate/languages.js.
  const char16_t* name;
};
constexpr Language kLanguages[] = {
    {"ru", u"Русский"},
    {"en", u"Английский"},
    {"sr-Latn", u"Сербский (латиница)"},
    {"sr-Cyrl", u"Сербский (кириллица)"},
    {"de", u"Немецкий"},
    {"fr", u"Французский"},
    {"es", u"Испанский"},
    {"it", u"Итальянский"},
    {"tr", u"Турецкий"},
    {"zh", u"Китайский"},
};
constexpr int kLastLanguage =
    kFirstLanguage + static_cast<int>(std::size(kLanguages)) - 1;

static_assert(kLastLanguage < kFirstResultItem);

constexpr size_t kMaxSourceLength = 5000;
constexpr base::TimeDelta kTimeout = base::Seconds(12);

int g_last_request_id = 0;
// Only one context menu can be open.
TranslateMenuObserver* g_current = nullptr;

}  // namespace

bool IsVelaMenuCommand(int command_id) {
  return command_id >= kTranslationItem && command_id <= kLastResultItem;
}

TranslateMenuObserver::TranslateMenuObserver(RenderViewContextMenuProxy* proxy)
    : proxy_(proxy) {}

TranslateMenuObserver::~TranslateMenuObserver() {
  if (g_current == this) {
    g_current = nullptr;
  }
}

// static
void TranslateMenuObserver::OnTranslation(int request_id,
                                          const std::u16string& text,
                                          bool success,
                                          const std::u16string& caption) {
  if (g_current && g_current->request_id_ == request_id) {
    g_current->Show(text, success, caption);
  }
}

void TranslateMenuObserver::SetRenderer(Renderer renderer) {
  renderer_ = std::move(renderer);
  renderer_.Run(translation_);
}

void TranslateMenuObserver::InitMenu(const content::ContextMenuParams& params) {
  content::BrowserContext* context = proxy_->GetBrowserContext();
  const std::u16string text(
      base::TrimWhitespace(params.selection_text, base::TRIM_ALL));
  // The extension does not run in incognito windows, and text from them must
  // not leave the computer without a click.
  if (text.empty() || text.size() > kMaxSourceLength ||
      context->IsOffTheRecord() ||
      !extensions::EventRouter::Get(context)->ExtensionHasEventListener(
          kCoreExtensionId, kTranslationRequested)) {
    return;
  }
  source_ = base::UTF16ToUTF8(text);
  if (on_demand_) {
    proxy_->AddMenuItem(kTranslateItem, Text(u"Перевести"));
    return;
  }
  request_id_ = ++g_last_request_id;
  translation_ = {Text(u"Перевод"), Text(u"Перевожу…"), false};
  g_current = this;

  languages_ = std::make_unique<ui::SimpleMenuModel>(this);
  for (int i = 0; i < static_cast<int>(std::size(kLanguages)); ++i) {
    languages_->AddItem(kFirstLanguage + i, Text(kLanguages[i].name));
  }

  proxy_->AddSeparator();
  proxy_->AddMenuItem(kTranslationItem, std::u16string());
  proxy_->AddMenuItem(kCopyTranslationItem, Text(u"Копировать перевод"));
  proxy_->AddSubMenu(kLanguagesItem, Text(u"Перевести на другой язык"),
                     languages_.get());

  timeout_.Start(
      FROM_HERE, kTimeout,
      base::BindOnce(&TranslateMenuObserver::Show, base::Unretained(this),
                     Text(u"Перевод не получен"), false, Text(u"Перевод")));
  DispatchToCore(context, kTranslationRequested,
                 base::ListValue().Append(request_id_).Append(source_));
}

void TranslateMenuObserver::Show(const std::u16string& text,
                                 bool success,
                                 const std::u16string& caption) {
  timeout_.Stop();
  translation_ = {caption.empty() ? Text(u"Перевод") : caption, text, success};
  if (renderer_) {
    renderer_.Run(translation_);
  }
}

bool TranslateMenuObserver::IsCommandIdSupported(int command_id) {
  return command_id >= kTranslationItem && command_id <= kLastLanguage;
}

bool TranslateMenuObserver::IsCommandIdEnabled(int command_id) {
  return command_id != kCopyTranslationItem || translation_.success;
}

void TranslateMenuObserver::ExecuteCommand(int command_id) {
  if (command_id == kCopyTranslationItem) {
    ui::ScopedClipboardWriter(ui::ClipboardBuffer::kCopyPaste)
        .WriteText(translation_.text);
    return;
  }
  // The panel has the full text, speech and the choice of language.
  const char* language = "";
  if (command_id >= kFirstLanguage && command_id <= kLastLanguage) {
    language = kLanguages[command_id - kFirstLanguage].code;
  }
  DispatchToCore(proxy_->GetBrowserContext(), kTranslationSelected,
                 base::ListValue().Append(source_).Append(language));
}

void TranslateMenuObserver::ExecuteCommand(int command_id, int event_flags) {
  ExecuteCommand(command_id);
}

void TranslateMenuObserver::OnMenuClosed() {
  timeout_.Stop();
  renderer_.Reset();
  if (g_current == this) {
    g_current = nullptr;
  }
}

}  // namespace vela
