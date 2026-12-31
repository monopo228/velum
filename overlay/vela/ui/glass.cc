// Part of Vela.

#include "vela/ui/glass.h"

#include <windows.h>

#include <dwmapi.h>

#include "base/win/windows_version.h"

namespace vela {

namespace {

bool g_on = false;

}  // namespace

bool IsGlassPossible() {
  // DWMWA_SYSTEMBACKDROP_TYPE appeared there.
  return base::win::GetVersion() >= base::win::Version::WIN11_22H2;
}

void SetGlass(bool on) {
  g_on = on && IsGlassPossible();
}

bool IsGlassOn() {
  return g_on;
}

uint8_t GetGlassMenuAlpha() {
  return g_on ? 128 : 255;
}

void PutGlassBehind(HWND window, bool dark) {
  const BOOL dark_mode = dark;
  ::DwmSetWindowAttribute(window, DWMWA_USE_IMMERSIVE_DARK_MODE, &dark_mode,
                          sizeof(dark_mode));
  const DWM_SYSTEMBACKDROP_TYPE type = DWMSBT_TRANSIENTWINDOW;
  ::DwmSetWindowAttribute(window, DWMWA_SYSTEMBACKDROP_TYPE, &type,
                          sizeof(type));
  // Windows shows a plain colour behind a window that is not active, and a menu
  // never is.
  ::DefWindowProc(window, WM_NCACTIVATE, TRUE, 0);
}

GlassPane::GlassPane(HWND above) : above_(above) {}

GlassPane::~GlassPane() {
  if (window_) {
    ::DestroyWindow(window_);
  }
}

void GlassPane::Show(const RECT& bounds, bool dark) {
  if (!window_) {
    static const ATOM window_class = [] {
      const WNDCLASSW description = {.lpfnWndProc = &::DefWindowProcW,
                                     .hInstance = ::GetModuleHandleW(nullptr),
                                     .lpszClassName = L"VelumGlass"};
      return ::RegisterClassW(&description);
    }();
    window_ = ::CreateWindowExW(
        WS_EX_NOREDIRECTIONBITMAP | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT |
            WS_EX_TOOLWINDOW,
        MAKEINTATOM(window_class), L"", WS_POPUP, 0, 0, 0, 0,
        ::GetWindow(above_, GW_OWNER), nullptr, ::GetModuleHandleW(nullptr),
        nullptr);
    if (!window_) {
      return;
    }
    const DWM_WINDOW_CORNER_PREFERENCE corners = DWMWCP_ROUND;
    ::DwmSetWindowAttribute(window_, DWMWA_WINDOW_CORNER_PREFERENCE, &corners,
                            sizeof(corners));
  }
  PutGlassBehind(window_, dark);
  ::SetWindowPos(window_, above_, bounds.left, bounds.top,
                 bounds.right - bounds.left, bounds.bottom - bounds.top,
                 SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER);
}

void GlassPane::Hide() {
  if (window_) {
    ::ShowWindow(window_, SW_HIDE);
  }
}

}  // namespace vela
