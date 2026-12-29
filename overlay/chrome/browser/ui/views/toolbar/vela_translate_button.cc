// Part of Vela.

#include "chrome/browser/ui/views/toolbar/vela_translate_button.h"

#include <optional>
#include <string>

#include "base/functional/bind.h"
#include "base/values.h"
#include "chrome/app/vector_icons/vector_icons.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/translate/chrome_translate_client.h"
#include "components/sessions/content/session_tab_helper.h"
#include "components/translate/content/browser/content_translate_driver.h"
#include "components/translate/core/browser/language_state.h"
#include "content/public/browser/browser_context.h"
#include "content/public/browser/web_contents.h"
#include "ui/base/metadata/metadata_impl_macros.h"
#include "ui/views/accessibility/view_accessibility.h"
#include "url/gurl.h"
#include "vela/browser/page_translation.h"
#include "vela/extensions/core_events.h"
#include "vela/text/text.h"

namespace {

// "sr-Latn" -> "sr".
std::string Language(const std::string& locale) {
  return locale.substr(0, locale.find_first_of("-_"));
}

}  // namespace

VelaTranslateButton::VelaTranslateButton()
    : VelaPill(base::BindRepeating(&VelaTranslateButton::Pressed,
                                   base::Unretained(this))) {
  SetVectorIcon(kTranslateOldIcon);
  SetVisible(false);
}

VelaTranslateButton::~VelaTranslateButton() {
  Follow(nullptr);
}

void VelaTranslateButton::Follow(content::WebContents* contents) {
  if (contents != web_contents()) {
    if (auto* old = web_contents()
                        ? ChromeTranslateClient::FromWebContents(web_contents())
                        : nullptr) {
      old->translate_driver()->RemoveLanguageDetectionObserver(this);
    }
    translation_changes_ = {};
    Observe(contents);
    if (contents) {
      if (auto* client = ChromeTranslateClient::FromWebContents(contents)) {
        client->translate_driver()->AddLanguageDetectionObserver(this);
      }
      vela::PageTranslation::CreateForWebContents(
          contents, sessions::SessionTabHelper::IdForTab(contents).id());
      translation_changes_ =
          vela::PageTranslation::FromWebContents(contents)->OnChange(
              base::BindRepeating(&VelaTranslateButton::Refresh,
                                  base::Unretained(this)));
    }
  }
  if (contents) {
    Refresh();
  }
}

void VelaTranslateButton::PrimaryPageChanged(content::Page& page) {
  Refresh();
}

void VelaTranslateButton::WebContentsDestroyed() {
  Follow(nullptr);
  SetVisible(false);
}

void VelaTranslateButton::OnLanguageDetermined(
    const translate::LanguageDetectionDetails& details) {
  Refresh();
}

void VelaTranslateButton::Refresh() {
  const bool translated =
      vela::PageTranslation::FromWebContents(web_contents())->translated();
  bool foreign = false;
  auto* client = ChromeTranslateClient::FromWebContents(web_contents());
  if (client && web_contents()->GetLastCommittedURL().SchemeIsHTTPOrHTTPS() &&
      !web_contents()->GetBrowserContext()->IsOffTheRecord()) {
    const std::string page(Language(
        client->GetLanguageState().source_language()));
    foreign = !page.empty() && page != "und" &&
              page != Language(
                          g_browser_process->GetApplicationLocale());
  }
  const std::u16string label = translated ? vela::Text(u"Оригинал") : vela::Text(u"Перевести");
  if (GetText() != label) {
    SetHighlight(label, std::nullopt);
  }
  const std::u16string hint =
      translated ? vela::Text(u"Показать страницу без перевода") : vela::Text(u"Перевести страницу");
  SetTooltipText(hint);
  GetViewAccessibility().SetName(hint);
  SetVisible(translated || foreign);
}

void VelaTranslateButton::Pressed() {
  if (web_contents()) {
    Translate(web_contents());
  }
}

// static
bool VelaTranslateButton::CanTranslate(content::WebContents* contents) {
  return contents && vela::PageTranslation::FromWebContents(contents) &&
         contents->GetLastCommittedURL().SchemeIsHTTPOrHTTPS() &&
         !contents->GetBrowserContext()->IsOffTheRecord();
}

// static
bool VelaTranslateButton::IsTranslated(content::WebContents* contents) {
  auto* const translation =
      contents ? vela::PageTranslation::FromWebContents(contents) : nullptr;
  return translation && translation->translated();
}

// static
void VelaTranslateButton::Translate(content::WebContents* contents) {
  vela::DispatchToCore(
      contents->GetBrowserContext(), vela::kPageTranslationRequested,
      base::ListValue().Append(
          vela::PageTranslation::FromWebContents(contents)->tab_id()));
}

BEGIN_METADATA(VelaTranslateButton)
END_METADATA
