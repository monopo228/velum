// Part of Vela.

#ifndef VELA_TEXT_TEXT_H_
#define VELA_TEXT_TEXT_H_

#include <string>
#include <string_view>

namespace vela {

// Words of Velum in the language of the browser: `russian` itself, or what the
// table in text.cc has for it. Other languages than those there get English.
// The words of Chromium come from its own resources, and those of the Vela
// Core extension from modules/core/i18n.
std::u16string Text(std::u16string_view russian);

}  // namespace vela

#endif  // VELA_TEXT_TEXT_H_
