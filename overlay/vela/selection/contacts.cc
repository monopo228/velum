// Part of Vela. Phones, letters and places.

#include <cmath>
#include <iterator>

#include "base/no_destructor.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/strings/stringprintf.h"
#include "base/strings/utf_string_conversions.h"
#include "third_party/libphonenumber/phonenumber_api.h"
#include "third_party/re2/src/re2/re2.h"
#include "vela/selection/scan.h"

namespace vela::selection {
namespace {

using i18n::phonenumbers::PhoneNumber;
using i18n::phonenumbers::PhoneNumberUtil;

std::string Degrees(double latitude, double longitude) {
  return base::StringPrintf("%.6f,%.6f", latitude, longitude);
}

// "44°48'44\"N": also without minutes or seconds.
constexpr char kAngle[] =
    "(-?\\d{1,3}(?:[.,]\\d+)?) ?° ?(?:(\\d{1,2}(?:[.,]\\d+)?) ?['′] ?)?"
    "(?:(\\d{1,2}(?:[.,]\\d+)?) ?(?:\"|″|''|”) ?)?";

double Angle(std::string degrees, std::string minutes, std::string seconds) {
  double all = 0;
  double scale = 1;
  for (std::string* part : {&degrees, &minutes, &seconds}) {
    base::ReplaceChars(*part, ",", ".", part);
    double value = 0;
    base::StringToDouble(*part, &value);
    all += value / scale;
    scale *= 60;
  }
  return all;
}

}  // namespace

std::optional<Found> ReadEmail(std::string_view text) {
  static const base::NoDestructor<re2::RE2> kEmail(
      "(?i)(?:mailto:|(?:e-?mail|mail|почта|эл\\. почта|correo): ?)?"
      "([a-z0-9][a-z0-9._%+-]{0,63}@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+"
      "[a-z]{2,24})");
  // "logo@2x.png"
  static const base::NoDestructor<re2::RE2> kFile(
      "(?i)\\.(?:png|jpe?g|gif|webp|svg|avif|js|css|html?|json|pdf|zip)$");
  std::string address;
  const std::string inner(Strip(text));
  if (inner.size() > 200 || !re2::RE2::FullMatch(inner, *kEmail, &address) ||
      address.contains("..") || address.contains(".@") ||
      re2::RE2::PartialMatch(address, *kFile)) {
    return std::nullopt;
  }
  Found found;
  found.kind = Kind::kEmail;
  found.plain = address;
  found.target = address;
  found.text = base::UTF8ToUTF16(address);
  return found;
}

std::optional<Found> ReadPhone(std::string_view text, const Context& context) {
  static const base::NoDestructor<re2::RE2> kPhone(
      "(?i)(?:(?:tel|phone|telephone|call|mob|mobile|fax|cell|whatsapp|viber|"
      "тел|телефон|моб|факс|telefon|telefono|teléfono|móvil|mobil|handy)"
      "\\.?:? ?)?(\\+?[\\d (][\\d ()./-]{5,24}\\d)");
  std::string number;
  std::string_view inner = Trim(text);
  while (inner.ends_with('.') || inner.ends_with(',') || inner.ends_with(';')) {
    inner.remove_suffix(1);
  }
  if (!re2::RE2::FullMatch(inner, *kPhone, &number)) {
    return std::nullopt;
  }
  size_t digits = 0;
  size_t marks = 0;
  for (char c : number) {
    digits += base::IsAsciiDigit(c);
    marks += !base::IsAsciiDigit(c) && c != '+';
  }
  const bool labelled = number.size() < inner.size();
  const bool international = number[0] == '+' || number.starts_with("00");
  if (digits < 7 || digits > 15) {
    return std::nullopt;
  }
  // Prices, dates, ranges and numbers of orders look alike. At home a phone
  // begins with a zero or a bracket and is divided into parts.
  if (!international && !labelled &&
      !((number[0] == '0' || number[0] == '(' || number.starts_with("8 (") ||
         number.starts_with("8-") || number.starts_with("8 8")) &&
        marks > 0)) {
    return std::nullopt;
  }
  static const base::NoDestructor<re2::RE2> kDate(
      "\\d{1,2}[./-]\\d{1,2}[./-]\\d{2,4}|\\d{4}[./-]\\d{1,2}[./-]\\d{1,2}|"
      "\\d+\\.\\d+");
  if (re2::RE2::FullMatch(number, *kDate)) {
    return std::nullopt;
  }

  std::string region = context.region;
  const size_t dot = context.host.rfind('.');
  if (dot != std::string::npos && context.host.size() - dot == 3) {
    region = base::ToUpperASCII(context.host.substr(dot + 1));
    region = region == "UK" ? "GB" : region;
  } else if (number.starts_with("8 (") || number.starts_with("8-") ||
             number.starts_with("8 8")) {
    region = "RU";
  }
  const PhoneNumberUtil* util = PhoneNumberUtil::GetInstance();
  PhoneNumber parsed;
  if (util->Parse(number, region, &parsed) !=
          PhoneNumberUtil::NO_PARSING_ERROR ||
      !(international ? util->IsPossibleNumber(parsed)
                      : util->IsValidNumber(parsed))) {
    return std::nullopt;
  }
  Found found;
  found.kind = Kind::kPhone;
  util->Format(parsed, PhoneNumberUtil::E164, &found.plain);
  std::string shown;
  util->Format(parsed, PhoneNumberUtil::INTERNATIONAL, &shown);
  found.text = base::UTF8ToUTF16(shown);
  return found;
}

std::optional<Found> ReadPlace(std::string_view text, const Context& context) {
  std::string inner(base::TrimString(text, " .,;()[]", base::TRIM_ALL));
  if (inner.size() > 100) {
    return std::nullopt;
  }
  double latitude = 0;
  double longitude = 0;
  static const base::NoDestructor<re2::RE2> kPlain(
      "(?i)(?:(?:gps|coordinates|координаты|koordinate|koordinaten|"
      "coordenadas):? ?)?([+−-]?\\d{1,2}[.,]\\d{3,}) ?°? ?([ns])?(?:[,;] ?| )"
      "([+−-]?\\d{1,3}[.,]\\d{3,}) ?°? ?([ew])?");
  static const base::NoDestructor<re2::RE2> kAngles(
      std::string("(?i)([ns])? ?") + kAngle +
      "([nsс]|с\\.? ?ш|ю\\.? ?ш|ј)?\\.?" + "[,;]? ?([ew])? ?" + kAngle +
      "([eowи]|в\\.? ?д|з\\.? ?д|з)?\\.?");
  std::string a, b, north, east;
  if (re2::RE2::FullMatch(inner, *kPlain, &a, &north, &b, &east)) {
    if (north.empty() != east.empty()) {
      return std::nullopt;
    }
    for (std::string* part : {&a, &b}) {
      base::ReplaceSubstringsAfterOffset(part, 0, "−", "-");
      base::ReplaceChars(*part, ",", ".", part);
      if (part->starts_with('+')) {
        part->erase(0, 1);
      }
    }
    base::StringToDouble(a, &latitude);
    base::StringToDouble(b, &longitude);
  } else {
    std::string n1, d1, m1, s1, n2, e1, d2, m2, s2, e2;
    if (!re2::RE2::FullMatch(inner, *kAngles, &n1, &d1, &m1, &s1, &n2, &e1, &d2,
                             &m2, &s2, &e2)) {
      return std::nullopt;
    }
    north = n1.empty() ? n2 : n1;
    east = e1.empty() ? e2 : e1;
    if (north.empty() || east.empty()) {
      return std::nullopt;
    }
    latitude = Angle(d1, m1, s1);
    longitude = Angle(d2, m2, s2);
  }
  // "O" is east in German and west in Spanish.
  if (east == "O" || east == "o") {
    if (context.page_language.starts_with("es")) {
      east = "W";
    } else if (!context.page_language.starts_with("de")) {
      return std::nullopt;
    }
  }
  if (north == "s" || north == "S" || north.starts_with("ю") || north == "Ј" ||
      north == "ј") {
    latitude = -latitude;
  }
  if (east == "w" || east == "W" || east.starts_with("з") ||
      east.starts_with("З")) {
    longitude = -longitude;
  }
  if (std::abs(latitude) > 90 || std::abs(longitude) > 180) {
    return std::nullopt;
  }
  Found found;
  found.kind = Kind::kPlace;
  found.target = Degrees(latitude, longitude);
  found.plain = base::StringPrintf("%.4f,%.4f", latitude, longitude);
  found.text =
      base::UTF8ToUTF16(base::StringPrintf("%.5f, %.5f", latitude, longitude));
  return found;
}

std::optional<Found> ReadAddress(std::string_view text) {
  const std::string inner(Strip(text));
  if (inner.size() < 10 || inner.size() > 220 || !HasDigit(inner) ||
      CountWords(inner) > 16 ||
      inner.find_first_of("=<>{}@") != std::string::npos) {
    return std::nullopt;
  }
  // The street and the house. A street alone or a house alone is no address.
  static const base::NoDestructor<re2::RE2> kStreets(
      // Russian: "ул. Ленина, д. 5", "Невский проспект, 28"
      "(?i:(?:^|[ ,])(?:ул|улица|пр|пр-т|просп|проспект|пер|переулок|пл|"
      "площадь|наб|набережная|бул|б-р|бульвар|ш|шоссе|аллея|проезд|тупик)"
      "(?:\\.| ) ?\\p{L}[\\p{L}\\d .«»-]{1,40},? (?:д\\.? ?|дом )?\\d{1,4})|"
      "(?:\\p{Lu}[\\p{L}-]+ (?:улица|проспект|переулок|площадь|набережная|"
      "бульвар|шоссе|аллея|проезд|тупик),? (?:д\\.? ?|дом )?\\d{1,4})|"
      "(?:\\p{Lu}[\\p{L}-]+ (?:ул|пр|пр-т|просп|наб|пер|пл|б-р|бул|ш)\\.?,? "
      "(?:д\\.? ?|дом )?\\d{1,4})|"
      "(?:г\\. ?\\p{Lu}.*(?:д\\.|дом) ?\\d{1,4})|"
      // Serbian: "Bulevar kralja Aleksandra 73", "Трг Николе Пашића 13"
      "(?:^|[ ,])(?:Ulica|ulica|Ul\\.|ul\\.|Bulevar|bulevar|Bul\\.|Trg|"
      "Kej|Улица|Ул\\.|Булевар|булевар|Бул\\.|Трг|Кеј) ?\\p{L}[\\p{L} "
      ".-]{1,40} "
      "\\d{1,4}|"
      // German: "Platz der Republik 1", "Friedrichstraße 43"
      "(?:\\p{Lu}[\\p{L}. -]*(?:straße|strasse|str\\.|platz|allee|weg|gasse|"
      "damm|ufer|ring|Straße|Platz|Allee|Weg|Ufer|Damm|Ring) ?\\d{1,4} ?\\p{L}?"
      "(?:,|$| \\d{4,5} ))|(?:Platz (?:der|des) \\p{Lu}\\p{L}+ \\d{1,4})|"
      // Spanish: "Calle de Alcalá, 42", "Plaza de Oriente s/n"
      "(?:^|[ ,])(?:Calle|C/|Avenida|Avda\\.?|Av\\.|Plaza|Paseo|Carrer|Ronda|"
      "Gran Vía|Pza\\.) ?[\\p{L} .]{0,40},? (?:(?:n[.º°]+ ?)?\\d{1,4}|s/n)");
  // English: "1600 Pennsylvania Avenue NW, Washington, DC 20500"
  static const base::NoDestructor<re2::RE2> kEnglish(
      "(?:^|[, ])\\d{1,5}[A-Za-z]? (?:[\\p{Lu}\\d][\\p{L}\\d.'-]* ){1,5}"
      "(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Way|"
      "Court|Ct|Square|Sq|Parkway|Pkwy|Place|Pl|Highway|Hwy|Row|Crescent|"
      "Terrace|Circle|Plaza|Embankment)\\b\\.?(?: [NSEW]{1,2}\\b\\.?)?"
      "(?:,|$| [A-Z])");
  // Any language: a street with a house, then the code of the post and a town.
  static const base::NoDestructor<re2::RE2> kPost(
      "^(?:\\p{Lu}[\\p{L}.'-]*)(?: [\\p{L}.'-]+){0,5},? \\d{1,4} ?\\p{L}?"
      "(?:/\\d+)?,? (?:[A-Z]{1,2}-)?\\d{4,6} \\p{Lu}[\\p{L} -]+(?:,.*)?$");
  static const base::NoDestructor<re2::RE2> kTown(
      "^(?:\\p{Lu}[\\p{L}.'-]*)(?: [\\p{L}.'-]+){0,4} \\d{1,4} ?\\p{L}?, "
      "(?:Beograd|Novi Sad|Niš|Kragujevac|Subotica|Zemun|Pančevo|Čačak|"
      "Београд|Нови Сад|Ниш|Крагујевац|Суботица|Земун|Zagreb|Sarajevo|"
      "Podgorica|Banja Luka|Ljubljana|Skopje|Berlin|München|Hamburg|Wien|"
      "Zürich|Madrid|Barcelona|Москва|Санкт-Петербург|Минск|Київ|Киев)(?:$|[^"
      "\\p{L}])");
  static const base::NoDestructor<re2::RE2> kBritish(
      "(?:\\d.*|(?:Street|Road|Avenue|Lane|Square), "
      ".*)\\b[A-Z]{1,2}\\d[A-Z\\d]? "
      "\\d[A-Z]{2}$");
  if (!re2::RE2::PartialMatch(inner, *kStreets) &&
      !re2::RE2::PartialMatch(inner, *kEnglish) &&
      !re2::RE2::PartialMatch(inner, *kPost) &&
      !re2::RE2::PartialMatch(inner, *kTown) &&
      !re2::RE2::PartialMatch(inner, *kBritish)) {
    return std::nullopt;
  }
  Found found;
  found.kind = Kind::kAddress;
  found.whole = false;  // It is also a text to translate.
  found.target = inner;
  found.text = base::UTF8ToUTF16(inner);
  return found;
}

}  // namespace vela::selection
