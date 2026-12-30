// Part of Vela. Works out "15000 − 32%". Reads the expression itself and
// never runs it as a program.

#include <algorithm>
#include <cmath>
#include <vector>

#include "base/containers/span.h"
#include "base/memory/raw_span.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "vela/selection/scan.h"

namespace vela::selection {
namespace {

constexpr size_t kLongest = 200;
constexpr int kDeepest = 32;

struct Token {
  char kind;  // 'n' number, 'r' root, or the sign itself; '%' percent.
  double value = 0;
  bool apart = false;     // Has a space before it.
  bool explicit_ = true;  // A sign that is used only in calculations.
  bool whole = false;     // A number without a decimal mark.
};

struct Sign {
  const char* text;
  char kind;
  bool explicit_;
};
constexpr Sign kSigns[] = {
    {"sqrt", 'r', true}, {"√", 'r', true},  {"**", '^', true},
    {"+", '+', true},    {"−", '-', true},  {"-", '-', false},
    {"×", '*', true},    {"*", '*', true},  {"∙", '*', true},
    {"⋅", '*', true},    {"·", '*', true},  {"•", '*', true},
    {"÷", '/', true},    {"/", '/', false}, {"∕", '/', true},
    {"⁄", '/', true},    {":", '/', false}, {"^", '^', true},
    {"%", '%', true},    {"(", '(', true},  {")", ')', true},
    {"[", '(', true},    {"]", ')', true},  {"²", '2', true},
    {"³", '3', true},    {"x", '*', false}, {"X", '*', false},
    {"х", '*', false},   {"Х", '*', false},
};

std::optional<std::vector<Token>> Split(std::string_view text, char mark) {
  std::vector<Token> tokens;
  std::vector<std::pair<size_t, double>> unclear;
  char certain = 0;
  bool apart = false;
  for (size_t at = 0; at < text.size();) {
    if (text[at] == ' ') {
      apart = true;
      ++at;
      continue;
    }
    if (std::optional<Number> number = ReadNumber(text, at)) {
      if (number->fraction) {
        unclear.emplace_back(tokens.size(), *number->fraction);
        const std::string_view written = text.substr(at, number->end - at);
        // Which mark it is: kept in the kind until the end.
        tokens.push_back(
            {written.find('.') != std::string_view::npos ? '.' : ',',
             number->value, apart});
      } else {
        tokens.push_back({'n', number->value, apart, true,
                          number->value == std::floor(number->value)});
        certain = number->mark ? number->mark : certain;
      }
      at = number->end;
    } else {
      const Sign* sign = std::ranges::find_if(kSigns, [&](const Sign& each) {
        return text.substr(at).starts_with(each.text);
      });
      if (sign == std::end(kSigns)) {
        return std::nullopt;
      }
      tokens.push_back({sign->kind, 0, apart, sign->explicit_});
      at += std::string_view(sign->text).size();
    }
    apart = false;
    if (tokens.size() > 100) {
      return std::nullopt;
    }
  }
  certain = certain ? certain : mark;
  for (const auto& [index, fraction] : unclear) {
    if (!certain) {
      return std::nullopt;
    }
    Token& token = tokens[index];
    token.value = token.kind == certain ? fraction : token.value;
    token.whole = token.kind != certain;
    token.kind = 'n';
  }
  return tokens;
}

// Dates, ranges, scores and phone numbers also have dashes and slashes.
bool LooksLikeMath(const std::vector<Token>& tokens) {
  bool sure = false;
  for (size_t i = 0; i < tokens.size(); ++i) {
    const Token& token = tokens[i];
    if (token.kind == 'n') {
      continue;
    }
    if (std::string_view("+-*/^").find(token.kind) == std::string_view::npos) {
      sure |= token.kind == 'r' || token.kind == '2' || token.kind == '3';
      continue;
    }
    if (token.explicit_) {
      // "+381 11" begins with a plus; that is no calculation.
      sure |= i > 0;
      continue;
    }
    if (i == 0 || i + 1 >= tokens.size() || tokens[i - 1].kind != 'n' ||
        tokens[i + 1].kind != 'n') {
      sure |=
          i > 0 && (tokens[i - 1].kind == ')' || tokens[i - 1].kind == '%' ||
                    (i + 1 < tokens.size() && tokens[i + 1].kind == '('));
      continue;
    }
    const Token& left = tokens[i - 1];
    const Token& right = tokens[i + 1];
    const bool spaced = token.apart && right.apart;
    if (token.kind == '-') {
      const bool years = left.whole && right.whole && left.value >= 1000 &&
                         left.value <= 2100 && right.value >= 1000 &&
                         right.value <= 2100;
      sure |= spaced && left.value > right.value && !years;
    } else if (token.kind == '/') {
      const bool even = left.value > 31 && right.value > 1 &&
                        left.value > right.value &&
                        std::fmod(left.value, right.value) == 0;
      sure |= (!left.whole || !right.whole)
                  ? spaced || !left.whole
                  : (spaced && left.value > 31) || even;
    } else {
      // "1920 x 1080" is a size. With other signs it is a calculation.
      sure |= !left.whole || !right.whole;
    }
  }
  return sure;
}

// "1920 × 1080"
bool IsScreen(const std::vector<Token>& tokens) {
  constexpr double kSides[] = {320,  360,  480,  540,  576,  600,  640,  720,
                               768,  800,  900,  960,  1024, 1050, 1080, 1200,
                               1280, 1366, 1440, 1536, 1600, 1680, 1920, 2048,
                               2160, 2400, 2560, 2880, 3440, 3840, 4320, 7680};
  return tokens.size() == 3 && tokens[1].kind == '*' &&
         std::ranges::contains(kSides, tokens[0].value) &&
         std::ranges::contains(kSides, tokens[2].value);
}

class Parser {
 public:
  explicit Parser(base::span<const Token> tokens) : tokens_(tokens) {}

  std::optional<double> Run() {
    const double value = Sum();
    return good_ && at_ == tokens_.size() && std::isfinite(value) &&
                   std::abs(value) < 1e15
               ? std::optional<double>(value)
               : std::nullopt;
  }

 private:
  char Peek() const { return at_ < tokens_.size() ? tokens_[at_].kind : 0; }

  double Fail() {
    good_ = false;
    return 0;
  }

  double Sum() {
    if (++depth_ > kDeepest) {
      return Fail();
    }
    double value = Product();
    while (good_ && (Peek() == '+' || Peek() == '-')) {
      const double sign = tokens_[at_++].kind == '+' ? 1 : -1;
      percent_ = false;
      const double next = Product();
      // "450 + 20%" adds a fifth of 450.
      value += sign * (percent_ ? value * next : next);
      percent_ = false;
    }
    --depth_;
    return value;
  }

  double Product() {
    double value = Power();
    while (good_) {
      const char sign = Peek();
      if (sign == '*' || sign == '/') {
        ++at_;
        const double next = Power();
        if (sign == '/' && next == 0) {
          return Fail();
        }
        value = sign == '*' ? value * next : value / next;
        percent_ = false;
      } else if (sign == '(' || sign == 'r') {
        value *= Power();  // "2(3 + 4)"
        percent_ = false;
      } else {
        break;
      }
    }
    return value;
  }

  double Power() {
    if (Peek() == '-' || Peek() == '+') {
      if (++depth_ > kDeepest) {
        return Fail();
      }
      const double value = tokens_[at_++].kind == '-' ? -Power() : Power();
      --depth_;
      return value;
    }
    double value = Atom();
    while (good_ && (Peek() == '2' || Peek() == '3')) {
      value = std::pow(value, tokens_[at_++].kind - '0');
    }
    if (Peek() == '^') {
      ++at_;
      if (++depth_ > kDeepest) {
        return Fail();
      }
      value = std::pow(value, Power());
      --depth_;
    }
    if (Peek() == '%') {
      ++at_;
      percent_ = true;
      return value / 100;
    }
    percent_ = false;
    return value;
  }

  double Atom() {
    switch (Peek()) {
      case 'n':
        return tokens_[at_++].value;
      case 'r': {
        ++at_;
        if (++depth_ > kDeepest) {
          return Fail();
        }
        const double value = Atom();
        --depth_;
        return value < 0 ? Fail() : std::sqrt(value);
      }
      case '(': {
        ++at_;
        const double value = Sum();
        percent_ = false;
        if (Peek() != ')') {
          return Fail();
        }
        ++at_;
        return value;
      }
    }
    return Fail();
  }

  const base::raw_span<const Token> tokens_;
  size_t at_ = 0;
  int depth_ = 0;
  bool good_ = true;
  bool percent_ = false;  // The last value was "20%".
};

}  // namespace

std::optional<Found> Calculate(std::string_view text, const Context& context) {
  if (text.size() > kLongest || !HasDigit(text)) {
    return std::nullopt;
  }
  std::string expression(text);
  const bool asked = expression.ends_with('=') || expression.ends_with('?');
  for (std::string_view end : {"?", "=", " "}) {
    while (base::EndsWith(expression, end)) {
      expression.resize(expression.size() - end.size());
    }
  }
  while (expression.starts_with("=") || expression.starts_with(" ")) {
    expression.erase(0, 1);
  }
  // "20% of 450"
  bool of = false;
  for (std::string_view word :
       {" of ", " от ", " von ", " de ", " del ", " od ", " од "}) {
    const size_t at = expression.find(word);
    if (at != std::string::npos && expression.substr(0, at).ends_with("%")) {
      expression = expression.substr(0, at) + " × " +
                   expression.substr(at + word.size());
      of = true;
      break;
    }
  }
  const std::optional<std::vector<Token>> tokens =
      Split(expression, DecimalMark(context.page_language));
  if (!tokens || tokens->size() < 2 ||
      (!of && !asked && !LooksLikeMath(*tokens)) || IsScreen(*tokens)) {
    return std::nullopt;
  }
  std::optional<double> value = Parser(*tokens).Run();
  if (!value) {
    return std::nullopt;
  }
  // 0.1 + 0.2 is 0.3.
  if (*value != 0) {
    const double unit =
        std::pow(10, 12 - std::ceil(std::log10(std::abs(*value))));
    const double rounded = std::round(*value * unit) / unit;
    value = std::isfinite(rounded) ? rounded : *value;
  }
  Found found;
  found.kind = Kind::kMath;
  found.text = ShowNumber(*value, 10);
  if (found.text.empty()) {
    return std::nullopt;
  }
  found.plain = base::NumberToString(*value);
  return found;
}

}  // namespace vela::selection
