// Part of Vela.

#ifndef CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_ZOOM_BUTTON_H_
#define CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_ZOOM_BUTTON_H_

#include "base/memory/raw_ref.h"
#include "base/memory/weak_ptr.h"
#include "base/time/time.h"
#include "chrome/browser/ui/views/toolbar/vela_pill.h"
#include "ui/base/metadata/metadata_header_macros.h"

class BrowserWindowInterface;

// Shows the zoom of the page while it is not the usual one. Opens the bubble
// with the zoom controls.
class VelaZoomButton : public VelaPill {
  METADATA_HEADER(VelaZoomButton, ToolbarButton)

 public:
  explicit VelaZoomButton(BrowserWindowInterface& browser);
  VelaZoomButton(const VelaZoomButton&) = delete;
  VelaZoomButton& operator=(const VelaZoomButton&) = delete;
  ~VelaZoomButton() override;

  // Follows the active tab. With the bubble open the button stays even at the
  // usual zoom.
  void Refresh(bool bubble_visible);

  // Takes its place in the toolbar, for a bubble that is about to open.
  void PrepareAsAnchor();

 private:
  void Pressed();
  void RefreshAfterLeaving();

  const raw_ref<BrowserWindowInterface> browser_;
  bool bubble_visible_ = false;
  base::TimeTicks bubble_closed_;
  base::WeakPtrFactory<VelaZoomButton> weak_factory_{this};
};

#endif  // CHROME_BROWSER_UI_VIEWS_TOOLBAR_VELA_ZOOM_BUTTON_H_
