// Part of Vela.

#include "vela/selection/scan.h"

#include <algorithm>
#include <cmath>
#include <iterator>

#include "base/i18n/case_conversion.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversion_utils.h"
#include "base/strings/utf_string_conversions.h"
#include "third_party/icu/source/common/unicode/uchar.h"

namespace vela::selection {
namespace {

base_icu::UChar32 CharAt(std::string_view text, size_t at) {
  base_icu::UChar32 code = 0;
  size_t index = at;
  return at < text.size() && base::ReadUnicodeCharacter(text, &index, &code)
             ? code
             : 0;
}

bool IsDigit(std::string_view text, size_t at) {
  return at < text.size() && base::IsAsciiDigit(text[at]);
}

size_t SkipSpace(std::string_view text, size_t at) {
  while (at < text.size() && text[at] == ' ') {
    ++at;
  }
  return at;
}

double ToDouble(const std::string& text) {
  double value = 0;
  base::StringToDouble(text, &value);
  return value;
}

struct Vulgar {
  const char* sign;
  double value;
};
constexpr Vulgar kVulgar[] = {
    {"½", 1. / 2}, {"⅓", 1. / 3}, {"⅔", 2. / 3}, {"¼", 1. / 4}, {"¾", 3. / 4},
    {"⅛", 1. / 8}, {"⅜", 3. / 8}, {"⅝", 5. / 8}, {"⅞", 7. / 8},
};

// "3/4" or "¾" at `at`.
std::optional<Number> ReadFraction(std::string_view text, size_t at) {
  for (const Vulgar& each : kVulgar) {
    if (text.substr(at).starts_with(each.sign)) {
      return Number{each.value, std::nullopt, 0,
                    at + std::string_view(each.sign).size()};
    }
  }
  size_t slash = at;
  while (IsDigit(text, slash)) {
    ++slash;
  }
  if (slash == at || slash - at > 2 || slash >= text.size() ||
      text[slash] != '/') {
    return std::nullopt;
  }
  size_t end = slash + 1;
  while (IsDigit(text, end)) {
    ++end;
  }
  const double top = ToDouble(std::string(text.substr(at, slash - at)));
  const double bottom =
      ToDouble(std::string(text.substr(slash + 1, end - slash - 1)));
  constexpr int kBottoms[] = {2, 3, 4, 5, 8, 16, 32, 64};
  if (top <= 0 || top >= bottom || !std::ranges::contains(kBottoms, bottom)) {
    return std::nullopt;
  }
  return Number{top / bottom, std::nullopt, 0, end};
}

// A number that may have a fraction: "1 1/2", "2½".
std::optional<Number> ReadMixed(std::string_view text,
                                size_t at,
                                bool fractions) {
  if (fractions) {
    if (std::optional<Number> only = ReadFraction(text, at)) {
      return only;
    }
  }
  std::optional<Number> number = ReadNumber(text, at);
  if (number && fractions && number->value == std::floor(number->value) &&
      !number->fraction && !number->mark) {
    const size_t next = SkipSpace(text, number->end);
    const bool sign = next < text.size() && !IsDigit(text, next);
    if (next > number->end || sign) {
      if (std::optional<Number> part = ReadFraction(text, next)) {
        number->value += part->value;
        number->end = part->end;
      }
    }
  }
  return number;
}

struct Joint {
  const char* text;
  Value::Shape shape;
  bool spaces;  // Needs spaces around it.
};
constexpr Joint kJoints[] = {
    {"-", Value::Shape::kRange, false},  {"...", Value::Shape::kRange, false},
    {"to", Value::Shape::kRange, true},  {"до", Value::Shape::kRange, true},
    {"bis", Value::Shape::kRange, true}, {"do", Value::Shape::kRange, true},
    {"до", Value::Shape::kRange, true},  {"a", Value::Shape::kRange, true},
    {"×", Value::Shape::kSizes, false},  {"x", Value::Shape::kSizes, false},
    {"х", Value::Shape::kSizes, false},  {"X", Value::Shape::kSizes, false},
    {"by", Value::Shape::kSizes, true},  {"на", Value::Shape::kSizes, true},
};

}  // namespace

Value::Value() = default;
Value::Value(const Value&) = default;
Value::~Value() = default;

std::string Clean(std::u16string_view text) {
  std::u16string out;
  out.reserve(text.size());
  for (char16_t c : text) {
    if (c == 0x00AD || (c >= 0x200B && c <= 0x200F) || c == 0x2060 ||
        c == 0xFEFF || (c >= 0x202A && c <= 0x202E) ||
        (c >= 0x2066 && c <= 0x2069)) {
      continue;
    }
    if (c == 0x00A0 || (c >= 0x2000 && c <= 0x200A) || c == 0x202F ||
        c == 0x205F || c == 0x3000 || c == '\t' || c == '\n' || c == '\r') {
      c = ' ';
    } else if (c >= 0x2010 && c <= 0x2015) {
      c = '-';
    } else if (c == 0x2019 || c == 0x2018 || c == 0x02BC) {
      c = '\'';
    } else if (c >= 0xFF01 && c <= 0xFF5E) {
      c = c - 0xFF01 + '!';
    }
    if (c == ' ' && (out.empty() || out.back() == ' ')) {
      continue;
    }
    out.push_back(c);
  }
  return std::string(Trim(base::UTF16ToUTF8(out)));
}

std::string Lower(std::string_view text) {
  return base::UTF16ToUTF8(base::i18n::ToLower(base::UTF8ToUTF16(text)));
}

size_t CharLength(std::string_view text, size_t at) {
  size_t length = 1;
  while (at + length < text.size() && (text[at + length] & 0xC0) == 0x80) {
    ++length;
  }
  return length;
}

bool IsLetterAt(std::string_view text, size_t at) {
  return u_isalpha(CharAt(text, at));
}

bool IsLetterBefore(std::string_view text, size_t at) {
  if (at == 0) {
    return false;
  }
  do {
    --at;
  } while (at > 0 && (text[at] & 0xC0) == 0x80);
  return IsLetterAt(text, at);
}

bool IsUpperAt(std::string_view text, size_t at) {
  return u_isupper(CharAt(text, at));
}

size_t CountWords(std::string_view text) {
  size_t words = 0;
  for (size_t i = 0; i < text.size(); i += CharLength(text, i)) {
    words += IsLetterAt(text, i) && !IsLetterBefore(text, i);
  }
  return words;
}

bool HasDigit(std::string_view text) {
  return std::ranges::any_of(text,
                             [](char c) { return base::IsAsciiDigit(c); });
}

std::string_view Trim(std::string_view text) {
  return base::TrimString(text, " ", base::TRIM_ALL);
}

std::string_view Strip(std::string_view text) {
  constexpr std::string_view kSigns[] = {
      "«", "»", "“", "”", "„", "≈", "•", "~",  "…", "*", " ", ".", ",", ";",
      ":", "!", "?", "(", ")", "[", "]", "\"", "=", "-", "|", "<", ">"};
  for (bool again = true; again;) {
    again = false;
    for (std::string_view sign : kSigns) {
      while (text.starts_with(sign)) {
        text.remove_prefix(sign.size());
        again = true;
      }
      while (text.ends_with(sign)) {
        text.remove_suffix(sign.size());
        again = true;
      }
    }
  }
  return text;
}

char DecimalMark(std::string_view language) {
  if (language.empty() || language == "und") {
    return 0;
  }
  if (language == "de-CH" || language == "es-MX" || language == "es-US") {
    return '.';
  }
  constexpr std::string_view kPoint[] = {"en", "zh", "ja", "ko", "th",
                                         "he", "iw", "hi", "ga", "mt"};
  return std::ranges::contains(kPoint, language.substr(0, language.find('-')))
             ? '.'
             : ',';
}

std::optional<Number> ReadNumber(std::string_view text, size_t at) {
  std::vector<std::string> runs(1);
  std::string marks;
  size_t end = at;
  // ".5"
  if (at + 1 < text.size() && (text[at] == '.' || text[at] == ',') &&
      IsDigit(text, at + 1)) {
    runs[0] = "0";
    marks = text[at];
    runs.emplace_back();
    ++end;
  } else if (!IsDigit(text, at)) {
    return std::nullopt;
  }
  while (end < text.size()) {
    const char c = text[end];
    if (base::IsAsciiDigit(c)) {
      runs.back() += c;
      ++end;
      continue;
    }
    if (!IsDigit(text, end + 1)) {
      break;
    }
    if (c == ' ' || c == '\'') {
      // Three digits after a space belong to the number. 5'11" is a height.
      const bool three = IsDigit(text, end + 2) && IsDigit(text, end + 3) &&
                         !IsDigit(text, end + 4);
      const bool fraction = marks.find_first_of(".,") != std::string::npos;
      if (!three || fraction || runs.back().size() > 3 ||
          (runs.size() > 1 && runs.back().size() != 3)) {
        break;
      }
    } else if (c != '.' && c != ',') {
      break;
    }
    marks += c == '\'' ? ' ' : c;
    runs.emplace_back();
    ++end;
  }
  size_t digits = 0;
  for (const std::string& run : runs) {
    digits += run.size();
  }
  if (digits > 18) {
    return std::nullopt;
  }

  // The runs [0, last] are groups of the whole part.
  const auto grouped = [&](size_t last, bool indian) {
    if (last == 0) {
      return true;
    }
    if (runs[0].empty() || runs[0].size() > 3 || runs[0][0] == '0') {
      return false;
    }
    for (size_t i = 1; i <= last; ++i) {
      if (runs[i].size() != 3 && !(indian && i < last && runs[i].size() == 2)) {
        return false;
      }
    }
    return true;
  };
  const auto join = [&](size_t first, size_t last) {
    std::string all;
    for (size_t i = first; i <= last; ++i) {
      all += runs[i];
    }
    return all;
  };
  Number number;
  number.end = end;
  const size_t last = runs.size() - 1;
  const size_t points = std::ranges::count(marks, '.');
  const size_t commas = std::ranges::count(marks, ',');
  const bool spaces = marks.find(' ') != std::string::npos;
  if (points + commas == 0) {
    if (!grouped(last, false)) {
      return std::nullopt;
    }
    number.value = ToDouble(join(0, last));
    return number;
  }
  const char final_mark = marks.back();
  const bool both = points && commas;
  const size_t finals = final_mark == '.' ? points : commas;
  if (final_mark == ' ' || (both && spaces) || (both && finals > 1)) {
    return std::nullopt;
  }
  if (both || (spaces && finals == 1)) {
    if (!grouped(last - 1, final_mark == '.')) {
      return std::nullopt;
    }
    number.value = ToDouble(join(0, last - 1) + "." + runs[last]);
    number.mark = final_mark;
    return number;
  }
  if (finals > 1) {
    if (spaces || !grouped(last, final_mark == ',')) {
      return std::nullopt;
    }
    number.value = ToDouble(join(0, last));
    number.mark = final_mark == '.' ? ',' : '.';
    return number;
  }
  const double fraction = ToDouble(runs[0] + "." + runs[1]);
  if (runs[1].size() == 3 && grouped(1, false)) {
    number.value = ToDouble(join(0, 1));
    number.fraction = fraction;
  } else {
    number.value = fraction;
    number.mark = final_mark;
  }
  return number;
}

std::optional<Value> ReadValue(std::string_view text, bool fractions) {
  size_t at = 0;
  while (at < text.size() && !IsDigit(text, at) &&
         !(fractions && ReadFraction(text, at))) {
    at += CharLength(text, at);
  }
  if (at > 0 && at < text.size() &&
      (text[at - 1] == '.' || text[at - 1] == ',') &&
      (at == 1 || text[at - 2] == ' ')) {
    --at;
  }
  std::vector<Number> numbers;
  std::optional<Number> first = ReadMixed(text, at, fractions);
  if (!first) {
    return std::nullopt;
  }
  Value value;
  size_t start = at;
  // A minus belongs to the number at the beginning or after a space.
  if (at > 0 && (text[at - 1] == '-' || text.substr(0, at).ends_with("−"))) {
    const size_t sign = at - (text[at - 1] == '-' ? 1 : 3);
    if (sign == 0 || text[sign - 1] == ' ' || text[sign - 1] == '(') {
      first->value = -first->value;
      start = sign;
    }
  }
  value.before = text.substr(0, start);
  // The same sign may stand before every number: "$10-$15".
  const std::string_view sign = Trim(value.before);
  numbers.push_back(*first);
  size_t end = first->end;
  while (numbers.size() < 3) {
    size_t next = SkipSpace(text, end);
    // 24" x 36", "10 cm x 15 cm"
    constexpr std::string_view kBetween[] = {"\"", "″",  "”",  "in", "cm",
                                             "mm", "ft", "см", "мм"};
    for (std::string_view unit : kBetween) {
      const size_t after = SkipSpace(text, next + unit.size());
      if (text.substr(next).starts_with(unit) && after < text.size() &&
          (text.substr(after).starts_with("x ") ||
           text.substr(after).starts_with("×") ||
           text.substr(after).starts_with("х ") ||
           text.substr(after).starts_with("by "))) {
        next = after;
        break;
      }
    }
    std::optional<Number> more;
    for (const Joint& joint : kJoints) {
      const std::string_view mark = joint.text;
      if (!text.substr(next).starts_with(mark) ||
          (numbers.size() > 1 && joint.shape != value.shape) ||
          (numbers.size() == 2 && joint.shape == Value::Shape::kRange)) {
        continue;
      }
      size_t from = next + mark.size();
      const bool spaced = next > end && from < text.size() && text[from] == ' ';
      if (joint.spaces && !spaced) {
        continue;
      }
      from = SkipSpace(text, from);
      if (!sign.empty() && sign.size() <= 4 &&
          text.substr(from).starts_with(sign)) {
        from = SkipSpace(text, from + sign.size());
      }
      more = ReadMixed(text, from, fractions);
      if (more && joint.shape == Value::Shape::kRange &&
          more->value <= numbers.back().value) {
        more.reset();
      }
      if (more) {
        value.shape = joint.shape;
        break;
      }
    }
    if (!more) {
      break;
    }
    numbers.push_back(*more);
    end = more->end;
  }
  value.after = text.substr(end);

  char mark = 0;
  for (const Number& number : numbers) {
    mark = number.mark ? number.mark : mark;
  }
  for (const Number& number : numbers) {
    value.numbers.push_back(number.value);
    value.fractions.push_back(number.fraction.value_or(number.value));
    value.ambiguous |= number.fraction.has_value();
  }
  if (value.ambiguous && mark) {
    // Another number tells which mark is which.
    for (size_t i = 0; i < numbers.size(); ++i) {
      if (numbers[i].fraction) {
        const bool decimal =
            text.substr(0, numbers[i].end).rfind(mark) >= numbers[i].end - 4;
        value.numbers[i] = decimal ? value.fractions[i] : value.numbers[i];
      }
    }
    value.fractions = value.numbers;
    value.ambiguous = false;
  }
  return value;
}

std::string Key(std::string_view word) {
  std::string key;
  for (size_t i = 0; i < word.size();) {
    const size_t length = CharLength(word, i);
    const std::string_view c = word.substr(i, length);
    i += length;
    if (c == "²") {
      key += '2';
    } else if (c == "³") {
      key += '3';
    } else if (c == "′") {
      key += '\'';
    } else if (c == "″" || c == "”" || c == "“") {
      key += '"';
    } else if (c == "º") {
      key += "°";
    } else if (c == "." || c == "·" || c == "⋅" || c == "^") {
      // "fl.oz" is "fl oz", but "л.с." is "лс".
    } else {
      key += c;
    }
  }
  return std::string(Trim(key));
}

bool IsLabel(std::string_view before, std::string_view after, bool* whole) {
  before = Strip(before);
  after = Strip(after);
  *whole = before.empty() && after.empty();
  return *whole ||
         (!HasDigit(before) && !HasDigit(after) && before.size() <= 60 &&
          CountWords(before) <= 3 && CountWords(after) <= 1 &&
          before.find_first_of("/=_{}<>\\") == std::string_view::npos &&
          after.find_first_of("/=_{}<>\\") == std::string_view::npos);
}

}  // namespace vela::selection
