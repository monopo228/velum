// Part of Vela.

#ifndef CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_ADDRESS_BUTTONS_H_
#define CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_ADDRESS_BUTTONS_H_

#include "base/memory/raw_ref.h"
#include "base/memory/weak_ptr.h"
#include "chrome/browser/ui/views/frame/app_menu_button.h"
#include "ui/base/metadata/metadata_header_macros.h"
#include "ui/views/controls/button/label_button.h"

class BrowserWindowInterface;

// Three dots at the end of the address bar: what can be done with the page.
class VelaPageMenuButton : public AppMenuButton {
  METADATA_HEADER(VelaPageMenuButton, AppMenuButton)

 public:
  explicit VelaPageMenuButton(BrowserWindowInterface& browser);
  VelaPageMenuButton(const VelaPageMenuButton&) = delete;
  VelaPageMenuButton& operator=(const VelaPageMenuButton&) = delete;
  ~VelaPageMenuButton() override;

  // AppMenuButton:
  void ShowMenuWithFlags(int run_types) override;
  bool ShouldPaintBorder() const override;

 private:
  const raw_ref<BrowserWindowInterface> browser_;
  base::WeakPtrFactory<VelaPageMenuButton> weak_factory_{this};
};

// Copies the whole address. Visible while the address is selected.
class VelaCopyAddressButton : public views::LabelButton {
  METADATA_HEADER(VelaCopyAddressButton, views::LabelButton)

 public:
  explicit VelaCopyAddressButton(BrowserWindowInterface& browser);
  VelaCopyAddressButton(const VelaCopyAddressButton&) = delete;
  VelaCopyAddressButton& operator=(const VelaCopyAddressButton&) = delete;
  ~VelaCopyAddressButton() override;

  // views::LabelButton:
  void StateChanged(ButtonState old_state) override;

 private:
  const raw_ref<BrowserWindowInterface> browser_;
};

#endif  // CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_ADDRESS_BUTTONS_H_
