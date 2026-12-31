// Part of Vela.

#ifndef VELA_UI_GLASS_CHECK_H_
#define VELA_UI_GLASS_CHECK_H_

#include "base/functional/callback_forward.h"
#include "vela/ui/glass.h"

class PrefRegistrySimple;
class PrefService;

namespace vela {

void RegisterGlassPrefs(PrefRegistrySimple* registry);

// The choice of the user, also the one made in 0.11.0.
GlassLevel ReadGlassLevel(PrefService* prefs);

// Finds out whether the video card copes with the see-through look: while the
// user moves a window, how much of it does Windows need to draw the desktop?
// What other programs load it with does not count. Three good answers in a row
// end it until the next version of the browser, three bad ones run `offer`, once
// for good. Between the moves of windows it costs nothing.
void StartGlassCheck(PrefService* prefs, base::RepeatingClosure offer);

}  // namespace vela

#endif  // VELA_UI_GLASS_CHECK_H_
