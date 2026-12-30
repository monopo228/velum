// Part of Vela.

#include "vela/selection/recognizer.h"

#include <algorithm>
#include <cmath>

#include "base/i18n/number_formatting.h"
#include "vela/selection/scan.h"

namespace vela::selection {
namespace {

// Longer texts are only looked at as Serbian or as an address.
constexpr size_t kLongestValue = 200;

}  // namespace

Context::Context() = default;
Context::Context(const Context&) = default;
Context::~Context() = default;
Found::Found() = default;
Found::Found(const Found&) = default;
Found& Found::operator=(const Found&) = default;
Found::~Found() = default;

std::optional<Found> Recognize(std::u16string_view selected,
                               const Context& context) {
  if (selected.empty() || selected.size() > 5000) {
    return std::nullopt;
  }
  const std::string text = Clean(selected);
  std::optional<Found> found;
  if (text.size() <= kLongestValue) {
    if (context.contacts) {
      found = ReadEmail(text);
      found = found ? found : ReadPlace(text, context);
      found = found ? found : ReadPhone(text, context);
    }
    // "½ lb" has no digits.
    if (!found && (HasDigit(text) || ReadValue(text, true))) {
      found = context.time ? ReadTime(text, context) : found;
      found = !found && context.money ? ReadMoney(text, context) : found;
      found = !found && context.units ? ReadUnits(text, context) : found;
      found = !found && context.math ? Calculate(text, context) : found;
    }
  }
  if (!found && context.contacts) {
    found = ReadAddress(text);
  }
  if (!found && context.script) {
    found = ReadSerbian(text, context);
  }
  return found;
}

std::u16string ShowNumber(double value, int digits) {
  if (value == 0) {
    return base::FormatDouble(0, 0);
  }
  const int size = static_cast<int>(std::floor(std::log10(std::abs(value))));
  if (size > 15 || size < -8) {
    return std::u16string();
  }
  return base::FormatDouble(value, 0, std::clamp(digits - 1 - size, 0, 12));
}

}  // namespace vela::selection
