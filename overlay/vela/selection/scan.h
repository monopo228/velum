// Part of Vela. Finding numbers and the words around them.

#ifndef VELA_SELECTION_SCAN_H_
#define VELA_SELECTION_SCAN_H_

#include <map>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "vela/selection/recognizer.h"

namespace vela::selection {

// All texts here are UTF-8 that went through Clean().

// One kind of space, dash, quote; no invisible characters; trimmed.
std::string Clean(std::u16string_view text);
std::string Lower(std::string_view text);

// Length in bytes of the character at `at`.
size_t CharLength(std::string_view text, size_t at);
bool IsLetterAt(std::string_view text, size_t at);
bool IsLetterBefore(std::string_view text, size_t at);
bool IsUpperAt(std::string_view text, size_t at);
size_t CountWords(std::string_view text);
bool HasDigit(std::string_view text);
std::string_view Trim(std::string_view text);
// Without the punctuation and brackets around it.
std::string_view Strip(std::string_view text);

// The mark between the whole part and the fraction in a language: '.' or ','.
// 0 if the language is not known.
char DecimalMark(std::string_view language);

struct Number {
  double value = 0;
  // "1.250" can be 1250 as well as 1.25. `value` is the first of them.
  std::optional<double> fraction;
  char mark = 0;  // The decimal mark if there certainly is one.
  size_t end = 0;
};

// Reads a number that starts at `at`. Nothing if it is a version, a date or
// other digits with marks that make no number.
std::optional<Number> ReadNumber(std::string_view text, size_t at);

// Numbers with what stands before and after them: "$10-15", "8.5 x 11 in".
struct Value {
  Value();
  Value(const Value&);
  ~Value();

  enum class Shape { kOne, kRange, kSizes };
  Shape shape = Shape::kOne;
  std::vector<double> numbers;
  bool ambiguous = false;  // About the mark; `numbers` has the big readings.
  std::vector<double> fractions;
  std::string_view before;
  std::string_view after;
};

// `fractions`: also "1 1/2" and "3/4".
std::optional<Value> ReadValue(std::string_view text, bool fractions);

// Words with their meanings, longest first. Keys are given as "mile|miles|mi".
// Keys with capitals are found only as they are written, others in any case.
template <typename T>
struct Match {
  T meaning;
  size_t length = 0;  // In the text.
};

template <typename T>
class Words {
 public:
  void Add(std::string_view keys, T meaning) {
    while (!keys.empty()) {
      const size_t bar = keys.find('|');
      map_.insert_or_assign(std::string(keys.substr(0, bar)), meaning);
      keys = bar == std::string_view::npos ? "" : keys.substr(bar + 1);
    }
  }
  const T* Get(std::string_view word) const;
  // The longest known word at the beginning or the end of `text`.
  std::optional<Match<T>> AtStart(std::string_view text) const;
  std::optional<Match<T>> AtEnd(std::string_view text) const;

 private:
  std::map<std::string, T, std::less<>> map_;
};

// "л. с." -> "л с", "m³/h" -> "m3/h".
std::string Key(std::string_view word);

template <typename T>
const T* Words<T>::Get(std::string_view word) const {
  const std::string key = Key(word);
  auto found = map_.find(key);
  if (found == map_.end()) {
    found = map_.find(Lower(key));
  }
  return found == map_.end() ? nullptr : &found->second;
}

template <typename T>
std::optional<Match<T>> Words<T>::AtStart(std::string_view text) const {
  std::optional<Match<T>> best;
  for (size_t end = 0; end < text.size() && end <= 40;) {
    end += CharLength(text, end);
    // Not in the middle of a word.
    if (end < text.size() && IsLetterAt(text, end) &&
        IsLetterBefore(text, end)) {
      continue;
    }
    if (const T* meaning = Get(text.substr(0, end))) {
      best = Match<T>{*meaning, end};
    }
  }
  return best;
}

template <typename T>
std::optional<Match<T>> Words<T>::AtEnd(std::string_view text) const {
  size_t start = text.size() > 40 ? text.size() - 40 : 0;
  while (start < text.size() && (text[start] & 0xC0) == 0x80) {
    ++start;
  }
  for (; start < text.size(); start += CharLength(text, start)) {
    if (start > 0 && IsLetterAt(text, start) && IsLetterBefore(text, start)) {
      continue;
    }
    if (const T* meaning = Get(text.substr(start))) {
      return Match<T>{*meaning, text.size() - start};
    }
  }
  return std::nullopt;
}

// The beginning and the end of a word for patterns: \b of RE2 knows only
// English letters.
inline constexpr char kWordStart[] = "(?:^|[^\\p{L}])";
inline constexpr char kWordEnd[] = "(?:$|[^\\p{L}])";

// Whether what is left around a value is only a short label: "Price:".

// `whole` is set if there is nothing at all.
bool IsLabel(std::string_view before, std::string_view after, bool* whole);

// The kinds. Each takes the cleaned text.
std::optional<Found> ReadMoney(std::string_view text, const Context& context);
std::optional<Found> ReadUnits(std::string_view text, const Context& context);
std::optional<Found> Calculate(std::string_view text, const Context& context);
std::optional<Found> ReadTime(std::string_view text, const Context& context);
std::optional<Found> ReadEmail(std::string_view text);
std::optional<Found> ReadPhone(std::string_view text, const Context& context);
std::optional<Found> ReadPlace(std::string_view text, const Context& context);
std::optional<Found> ReadAddress(std::string_view text);
std::optional<Found> ReadSerbian(std::string_view text, const Context& context);

}  // namespace vela::selection

#endif  // VELA_SELECTION_SCAN_H_
