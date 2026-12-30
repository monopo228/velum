// Part of Vela. Serbian Cyrillic and Latin, the same rules as in
// modules/core/translate/translit.js.

#include <algorithm>
#include <iterator>

#include "base/i18n/case_conversion.h"
#include "base/no_destructor.h"
#include "base/strings/strcat.h"
#include "base/strings/utf_string_conversions.h"
#include "third_party/re2/src/re2/re2.h"
#include "vela/selection/scan.h"

namespace vela::selection {
namespace {

constexpr size_t kLongest = 5000;

struct Pair {
  const char* cyrillic;
  const char* latin;
};
constexpr Pair kPairs[] = {
    {"љ", "lj"}, {"њ", "nj"}, {"џ", "dž"}, {"а", "a"}, {"б", "b"}, {"в", "v"},
    {"г", "g"},  {"д", "d"},  {"ђ", "đ"},  {"е", "e"}, {"ж", "ž"}, {"з", "z"},
    {"и", "i"},  {"ј", "j"},  {"к", "k"},  {"л", "l"}, {"м", "m"}, {"н", "n"},
    {"о", "o"},  {"п", "p"},  {"р", "r"},  {"с", "s"}, {"т", "t"}, {"ћ", "ć"},
    {"у", "u"},  {"ф", "f"},  {"х", "h"},  {"ц", "c"}, {"ч", "č"}, {"ш", "š"},
};

std::string Upper(std::string_view text) {
  return base::UTF16ToUTF8(base::i18n::ToUpper(base::UTF8ToUTF16(text)));
}

std::string ToLatin(std::string_view text) {
  std::string out;
  for (size_t i = 0; i < text.size();) {
    const size_t length = CharLength(text, i);
    const std::string_view letter = text.substr(i, length);
    const std::string low = Lower(letter);
    const Pair* pair = std::ranges::find(kPairs, low, &Pair::cyrillic);
    if (pair == std::end(kPairs)) {
      out += letter;
    } else if (low == letter) {
      out += pair->latin;
    } else {
      // ЊЕГОШ is NJEGOŠ, but Његош is Njegoš.
      const size_t next = i + length;
      const bool all =
          next < text.size() && IsLetterAt(text, next)
              ? IsUpperAt(text, next)
              : i > 0 && IsLetterBefore(text, i) && IsUpperAt(text, i - 2);
      const std::string_view latin = pair->latin;
      const size_t first = CharLength(latin, 0);
      out += all ? Upper(latin)
                 : Upper(latin.substr(0, first)) +
                       std::string(latin.substr(first));
    }
    i += length;
  }
  return out;
}

std::string WordToCyrillic(std::string_view word) {
  // Words that are not Serbian stay as they are.
  static const base::NoDestructor<re2::RE2> kForeign("(?i)[qwxy]|[äöüßéáàêô]");
  static const base::NoDestructor<re2::RE2> kSplit(
      "(?i)^(?:(?:in|kon|van)(?:jekc|jug|jezi)|(?:nad|od|pod|pred)ž(?:[eiou]|a["
      "^ck])|"
      "tanjug)");
  const std::string text(word);
  if (re2::RE2::PartialMatch(text, *kForeign)) {
    return text;
  }
  const bool split = re2::RE2::PartialMatch(text, *kSplit);
  const std::string low = Lower(text);
  if (low.size() != text.size()) {
    return text;
  }
  std::string out;
  for (size_t i = 0; i < text.size();) {
    const Pair* found = nullptr;
    for (const Pair& pair : kPairs) {
      const std::string_view latin = pair.latin;
      const bool two = latin == "lj" || latin == "nj" || latin == "dž";
      if (std::string_view(low).substr(i).starts_with(latin) &&
          !(two && split)) {
        found = &pair;
        break;
      }
    }
    if (!found) {
      const size_t length = CharLength(text, i);
      out += text.substr(i, length);
      i += length;
      continue;
    }
    out += IsUpperAt(text, i) ? Upper(found->cyrillic) : found->cyrillic;
    i += std::string_view(found->latin).size();
  }
  return out;
}

std::string ToCyrillic(std::string_view text) {
  static const base::NoDestructor<re2::RE2> kPart(
      "((?:https?://|www\\.)\\S+|\\S+@\\S+|\\S+\\.(?:rs|com|org|net)\\b)|"
      "(\\p{Latin}+)");
  std::string out;
  while (!text.empty()) {
    std::string_view address;
    std::string_view word;
    std::string_view rest = text;
    if (!re2::RE2::FindAndConsume(&rest, *kPart, &address, &word)) {
      break;
    }
    const std::string_view part = address.empty() ? word : address;
    out += text.substr(0, part.data() - text.data());
    out += address.empty() ? WordToCyrillic(word) : std::string(address);
    text = rest;
  }
  return out + std::string(text);
}

}  // namespace

std::optional<Found> ReadSerbian(std::string_view text,
                                 const Context& context) {
  const std::string page =
      context.page_language.substr(0, context.page_language.find('-'));
  if (text.size() > kLongest || page == "hr" || page == "sl" || page == "mk") {
    return std::nullopt;
  }
  const std::string all(text);
  const bool serbian = page == "sr" || page == "bs";
  static const base::NoDestructor<re2::RE2> kCyrillic("[ЂђЉљЊњЋћЏџЈј]");
  Found found;
  found.kind = Kind::kScript;
  found.whole = false;
  // Any Cyrillic word of a Serbian page is Serbian.
  static const base::NoDestructor<re2::RE2> kAnyCyrillic("\\p{Cyrillic}");
  if (re2::RE2::PartialMatch(all, serbian ? *kAnyCyrillic : *kCyrillic)) {
    // Macedonian has ѓ, ќ and ѕ, Russian and others have й, ы, э, ю, я.
    static const base::NoDestructor<re2::RE2> kOther(
        "(?i)[ѓќѕѐѝйщъыьэюяёіїєґў]");
    // The rest of the letters is in Macedonian as well.
    static const base::NoDestructor<re2::RE2> kSure(base::StrCat(
        {"(?i)[ђћ]|", kWordStart, "(?:је|у|су|са|и|за)", kWordEnd}));
    static const base::NoDestructor<re2::RE2> kMacedonian(base::StrCat(
        {"(?i)", kWordStart,
         "(?:во|од|со|што|јас|ќе|оваа|овој|македон\\p{L}*|дека|беше|ние|вие|"
         "тоа|каде|најблиската|\\p{L}{3,}(?:ата|иот|ите|ето|ува|дете|вте))",
         kWordEnd}));
    if (re2::RE2::PartialMatch(all, *kOther) ||
        (!serbian && !re2::RE2::PartialMatch(all, *kSure)) ||
        (!serbian && re2::RE2::PartialMatch(all, *kMacedonian))) {
      return std::nullopt;
    }
    found.plain = ToLatin(text);
  } else {
    static const base::NoDestructor<re2::RE2> kOther(
        "(?i)[qwxyäöüßéáíóúýěřňťďľĺŕôąęłńśźżőűşğıțăâî]");
    // Words that Croatian, Slovene and Czech do not share.
    static const base::NoDestructor<re2::RE2> kSure(base::StrCat(
        {"(?i)đ|", kWordStart,
         "(?:šta|gde|takođe|reč|reči|vreme|ljudi|vest|vesti|ovde|uvek|"
         "srbij\\p{L}*|srpsk\\p{L}*|beograd\\p{L}*|\\p{L}+ić)",
         kWordEnd}));
    // On a Serbian page less is enough.
    static const base::NoDestructor<re2::RE2> kLikely(base::StrCat(
        {"(?i)[čćžš]|nj|lj|dž|", kWordStart,
         "(?:je|su|i|u|na|se|da|za|od|sa|ili|koji|koja|kao|nije|dobar|dan)",
         kWordEnd}));
    static const base::NoDestructor<re2::RE2> kSlovene(base::StrCat(
        {"(?i)", kWordStart,
         "(?:ki|bodo|kaj|tudi|lahko|ker|več|sem|kje|ljubljan\\p{L}*|gdje|"
         "što|tko|tjedan|ljekarna|hrvatsk\\p{L}*|zagreb\\p{L}*)",
         kWordEnd}));
    if (re2::RE2::PartialMatch(all, *kOther) ||
        !re2::RE2::PartialMatch(all, serbian ? *kLikely : *kSure) ||
        (!serbian && re2::RE2::PartialMatch(all, *kSlovene))) {
      return std::nullopt;
    }
    found.plain = ToCyrillic(text);
  }
  if (found.plain == all) {
    return std::nullopt;
  }
  found.text = base::UTF8ToUTF16(found.plain);
  return found;
}

}  // namespace vela::selection
