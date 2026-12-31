// Part of Vela. What this copy of the browser is and where it gets new ones
// from. The version is changed by tools/version.py, the keys are made by
// tools/update_keys.mjs.

#ifndef VELA_UPDATES_RELEASE_H_
#define VELA_UPDATES_RELEASE_H_

namespace vela {

// Shown to people. The number that decides what is newer is the version of
// chrome.exe: its last part is the one of Chromium times 100 plus our build.
inline constexpr char kReleaseVersion[] = "0.10.2";

// "owner/name" on GitHub. Without it the browser does not look for updates.
inline constexpr char kReleaseRepository[] = "monopo228/velum";

// Boolean preference of the browser: looks for updates and installs them.
inline constexpr char kAutomaticUpdatesPref[] = "vela.updates.automatic";

// Ed25519. Either of them may sign an update; the second is a spare that is
// kept away from the computer, for the day when the first is lost.
inline constexpr const char* kReleaseKeys[] = {
    "4Pt3rk9TPQDem6IHDc3GKhRNXmIDUfFRsdk7R8GlDnU=",
    "zs4sCI8IGKtCWCeXMjuwwsKZ7p0X4Od/XWLHfw45tNo=",
};

}  // namespace vela

#endif  // VELA_UPDATES_RELEASE_H_
