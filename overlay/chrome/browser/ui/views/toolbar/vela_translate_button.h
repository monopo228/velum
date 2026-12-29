// Part of Vela.

#ifndef CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_TRANSLATE_BUTTON_H_
#define CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_TRANSLATE_BUTTON_H_

#include "base/callback_list.h"
#include "chrome/browser/ui/views/toolbar/vela_pill.h"
#include "components/translate/core/browser/translate_driver.h"
#include "content/public/browser/web_contents_observer.h"
#include "ui/base/metadata/metadata_header_macros.h"

// Translates the whole page. Visible while the page is in a language other than
// the browser's own.
class VelaTranslateButton
    : public VelaPill,
      public content::WebContentsObserver,
      public translate::TranslateDriver::LanguageDetectionObserver {
  METADATA_HEADER(VelaTranslateButton, ToolbarButton)

 public:
  VelaTranslateButton();
  VelaTranslateButton(const VelaTranslateButton&) = delete;
  VelaTranslateButton& operator=(const VelaTranslateButton&) = delete;
  ~VelaTranslateButton() override;

  // `contents` is the active tab.
  void Follow(content::WebContents* contents);

  // The same for other places that offer the translation of a page.
  static bool CanTranslate(content::WebContents* contents);
  static bool IsTranslated(content::WebContents* contents);
  static void Translate(content::WebContents* contents);

  // content::WebContentsObserver:
  void PrimaryPageChanged(content::Page& page) override;
  void WebContentsDestroyed() override;

  // translate::TranslateDriver::LanguageDetectionObserver:
  void OnLanguageDetermined(
      const translate::LanguageDetectionDetails& details) override;

 private:
  void Refresh();
  void Pressed();

  base::CallbackListSubscription translation_changes_;
};

#endif  // CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_TRANSLATE_BUTTON_H_
