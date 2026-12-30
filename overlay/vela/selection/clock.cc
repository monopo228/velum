// Part of Vela. "10 AM EST" in the time of the user. The rules of the zones
// come with Chromium (ICU).

#include <algorithm>
#include <cmath>
#include <iterator>
#include <memory>

#include "base/i18n/time_formatting.h"
#include "base/no_destructor.h"
#include "base/strings/strcat.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_split.h"
#include "base/strings/string_util.h"
#include "base/strings/stringprintf.h"
#include "base/strings/utf_string_conversions.h"
#include "third_party/icu/source/i18n/unicode/gregocal.h"
#include "third_party/icu/source/i18n/unicode/timezone.h"
#include "third_party/re2/src/re2/re2.h"
#include "vela/selection/scan.h"

namespace vela::selection {
namespace {

struct Zone {
  const char* id;  // Of the tz database, or "GMT-05:00".
  const char* names;
};

// Short names. The ones that several countries use are not here: IST, CST
// without AM or PM, AST, BST outside of British pages.
constexpr Zone kShort[] = {
    {"GMT", "utc|gmt|z|ut|гринвич|по гринвичу|гринвичу|cut|мск-3|мск−3"},
    {"GMT-05:00", "est|cdt"},
    {"GMT-04:00", "edt"},
    {"America/New_York",
     "et|eastern time|eastern|us eastern|us eastern time|eastern standard time|"
     "eastern daylight time|ostküstenzeit|hora del este"},
    {"America/Chicago", "ct|central time|us central time|us central"},
    {"GMT-06:00", "central standard time|mdt"},
    {"America/Denver", "mt|mountain time|us mountain time"},
    {"GMT-07:00", "mst|pdt"},
    {"GMT-08:00", "pst"},
    {"America/Los_Angeles",
     "pt|pacific time|pacific|us pacific|us pacific time|pacific standard time|"
     "pacific daylight time|тихоокеанскому времени|hora del pacífico"},
    {"GMT+01:00", "cet|mez|mitteleuropäische zeit|hora central europea"},
    {"GMT+02:00", "cest|mesz|eet|cat|sast"},
    {"GMT+03:00", "eest|msk|мск|eat|trt"},
    {"GMT", "wet"},
    {"GMT+01:00", "west|wat"},
    {"GMT+08:00", "hkt|sgt|awst|pht|china standard time"},
    {"GMT+09:00", "jst|kst"},
    {"GMT+10:00", "aest"},
    {"GMT+11:00", "aedt"},
    {"GMT+12:00", "nzst"},
    {"GMT+13:00", "nzdt"},
    {"GMT-03:00", "brt|art"},
    {"GMT+04:00", "gst"},
    {"GMT+05:00", "екатеринбургскому"},
};

// Beginnings of the names of cities and countries, for all the languages of
// the browser and the cases of Russian and Serbian.
constexpr Zone kPlaces[] = {
    {"Asia/Shanghai",
     "beijing|пекин|peking|pekín|shanghai|шанхай|schanghai|šangaj|china|"
     "chinese|китайск|китае|kineskom|пекиншк|пекинг"},
    {"Europe/Moscow",
     "moscow|москв|московск|moskau|moscú|moskv|moskovsk|petersburg|петербург"},
    {"Europe/London",
     "london|лондон|londres|uk|british|британск|британии|england|лондонск"},
    {"Europe/Berlin", "berlin|берлин|berlín|deutsch|german|германск|германии"},
    {"Europe/Paris", "paris|париж|parís|pariz|french|париз"},
    {"Europe/Belgrade",
     "belgrade|белград|belgrad|beograd|београд|belgrado|serbia|serbian|сербск|"
     "сербии|srbij"},
    {"Europe/Madrid", "madrid|мадрид|мадриду"},
    {"Europe/Rome", "rome|рим|rom|roma|rim"},
    {"Europe/Vienna", "vienna|вен|wien|viena|beč"},
    {"Europe/Zurich", "zurich|цюрих|zürich|geneva|женев"},
    {"Europe/Warsaw", "warsaw|варшав|warschau|varsovia|varšav"},
    {"Europe/Prague", "prague|праг|prag|praga"},
    {"Europe/Athens", "athens|афин|athen|atenas|atin"},
    {"Europe/Istanbul",
     "istanbul|стамбул|estambul|turkey|турци|carigrad|цариград|истанбул"},
    {"Europe/Kyiv", "kyiv|kiev|киев|київ|kiew|kijev|кијев"},
    {"Europe/Minsk", "minsk|минск"},
    {"Europe/Helsinki", "helsinki|хельсинк|helsink"},
    {"Europe/Lisbon", "lisbon|лиссабон|lissabon|lisboa|lisabon"},
    {"Asia/Yekaterinburg", "yekaterinburg|екатеринбург|jekaterinburg"},
    {"Asia/Novosibirsk", "novosibirsk|новосибирск|nowosibirsk"},
    {"Asia/Vladivostok", "vladivostok|владивосток|wladiwostok"},
    {"Asia/Almaty", "almaty|алмат|astana|астан"},
    {"Asia/Tashkent", "tashkent|ташкент"},
    {"Asia/Tbilisi", "tbilisi|тбилис|tiflis"},
    {"Asia/Yerevan", "yerevan|ереван|eriwan"},
    {"Asia/Baku", "baku|баку"},
    {"Asia/Tokyo", "tokyo|токи|tokio|japan|япон|tokij"},
    {"Asia/Seoul", "seoul|сеул|korea|корей|seúl"},
    {"Asia/Hong_Kong", "hong kong|гонконг|hongkong"},
    {"Asia/Singapore", "singapore|сингапур|singapur"},
    {"Asia/Taipei", "taipei|тайбэ"},
    {"Asia/Bangkok", "bangkok|бангкок"},
    {"Asia/Jakarta", "jakarta|джакарт"},
    {"Asia/Kolkata",
     "india|indian|mumbai|delhi|new delhi|bangalore|инди|мумба|дели|indien"},
    {"Asia/Dubai", "dubai|дуба|dubái|abu dhabi"},
    {"Asia/Jerusalem", "jerusalem|tel aviv|израил|israel|тель-авив|иерусалим"},
    {"Africa/Cairo", "cairo|каир|kairo|el cairo"},
    {"Australia/Sydney", "sydney|сидне|sídney|sidnej|melbourne|мельбурн"},
    {"Pacific/Auckland", "auckland|окленд|wellington|new zealand"},
    {"America/New_York",
     "new york|нью-йорк|nueva york|njujork|њујорк|washington|вашингтон|boston|"
     "eastern us|toronto|торонто|miami|майами"},
    {"America/Chicago", "chicago|чикаго|texas|dallas|houston|čikag|чикаг"},
    {"America/Denver", "denver|денвер"},
    {"America/Los_Angeles",
     "los angeles|лос-анджелес|california|калифорн|san francisco|"
     "сан-франциско|seattle|сиэтл|kalifornisch"},
    {"America/Sao_Paulo", "são paulo|sao paulo|сан-паулу|brasilia|brasília"},
    {"America/Argentina/Buenos_Aires", "buenos aires|буэнос-айрес"},
    {"America/Mexico_City", "mexico city|мехико|ciudad de méxico|cdmx"},
};

constexpr const char* kMonths[] = {
    "jan|januar|янв|ene|јан",
    "feb|фев|феб",
    "mar|мар|mär|mrz",
    "apr|апр|abr",
    "may|mai|мая|май|maj|мај",
    "jun|июн|јун",
    "jul|июл|јул",
    "aug|авг|ago|avg",
    "sep|сен|set|септ",
    "oct|okt|окт",
    "nov|ноя|нов",
    "dec|dez|дек|dic|дец",
};

constexpr char kWeekdays[] =
    "monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|"
    "thu|thur|thurs|fri|sat|sun|понедельник|вторник|среда|среду|четверг|"
    "пятница|пятницу|суббота|субботу|воскресенье|пн|вт|ср|чт|пт|сб|вс|montag|"
    "dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|mo|di|mi|do|fr|sa|so|"
    "lunes|martes|miércoles|jueves|viernes|sábado|domingo|ponedeljak|utorak|"
    "sreda|četvrtak|petak|subota|nedelja|понедељак|уторак|среда|четвртак|петак|"
    "субота|недеља";

struct Day {
  int year = 0;
  int month = 0;  // From 1.
  int day = 0;
  int shift = 0;  // "tomorrow"
};

const re2::RE2& Pattern(const char* text) {
  static base::NoDestructor<std::map<const char*, std::unique_ptr<re2::RE2>>>
      patterns;
  std::unique_ptr<re2::RE2>& found = (*patterns)[text];
  if (!found) {
    found = std::make_unique<re2::RE2>(text);
    DCHECK(found->ok()) << found->error();
  }
  return *found;
}

int MonthOf(std::string_view word) {
  int number = 0;
  for (const char* names : kMonths) {
    ++number;
    for (std::string_view start : base::SplitStringPiece(
             names, "|", base::KEEP_WHITESPACE, base::SPLIT_WANT_ALL)) {
      if (word.starts_with(start)) {
        return number;
      }
    }
  }
  return 0;
}

// Takes the date out of `text`. False if something looks like a date but
// cannot be understood for sure.
bool TakeDay(std::string* text, const Context& context, bool half, Day* day) {
  constexpr char kNumeric[] =
      "(^|[^\\d.:/])(\\d{1,2})([./])(\\d{1,2})[./](\\d{4}|\\d{2})($|[^\\d.:/])";
  constexpr char kIso[] = "(\\d{4})-(\\d{2})-(\\d{2})t?";
  constexpr char kDayFirst[] =
      "(\\d{1,2})(?:\\.|st|nd|rd|th|-го)? ?(?:de |of )?"
      "(\\p{L}{3,12})\\.?,?(?: de| del)? ?(\\d{4})?(?: ?года?| ?г\\.)?";
  constexpr char kMonthFirst[] =
      "(\\p{L}{3,9})\\.? (\\d{1,2})(?:st|nd|rd|th)?(?:,? "
      "(\\d{4}))?($|[^\\d:.])";
  std::string a, b, c, mark, edge, tail;
  if (re2::RE2::PartialMatch(*text, Pattern(kIso), &a, &b, &c)) {
    base::StringToInt(a, &day->year);
    base::StringToInt(b, &day->month);
    base::StringToInt(c, &day->day);
    re2::RE2::Replace(text, Pattern(kIso), " ");
    // "2027-01-05T10:00:00-08:00": not a range that ends at eight.
    re2::RE2::Replace(text, Pattern("(:\\d{2}(?:\\.\\d+)?)([+-]\\d{2}:?\\d{2})$"),
                      "\\1 utc\\2");
    return true;
  }
  if (re2::RE2::PartialMatch(*text, Pattern(kNumeric), &edge, &a, &mark, &b, &c,
                             &tail)) {
    int first = 0;
    int second = 0;
    base::StringToInt(a, &first);
    base::StringToInt(b, &second);
    base::StringToInt(c, &day->year);
    day->year += day->year < 100 ? 2000 : 0;
    const bool american = context.page_language == "en-US" || half;
    if (mark == "/" && first <= 12 && second <= 12 && first != second &&
        !american && context.page_language.starts_with("en")) {
      return false;
    }
    const bool month_first = mark == "/" && second > 12
                                 ? true
                                 : mark == "/" && first <= 12 && american;
    day->day = month_first ? second : first;
    day->month = month_first ? first : second;
    re2::RE2::Replace(text, Pattern(kNumeric), "\\1 \\6");
    return true;
  }
  if (re2::RE2::PartialMatch(*text, Pattern(kMonthFirst), &a, &b, &c, &tail) &&
      MonthOf(a)) {
    day->month = MonthOf(a);
    base::StringToInt(b, &day->day);
    base::StringToInt(c, &day->year);
    re2::RE2::Replace(text, Pattern(kMonthFirst), " \\4");
    return true;
  }
  if (re2::RE2::PartialMatch(*text, Pattern(kDayFirst), &a, &b, &c) &&
      MonthOf(b)) {
    day->month = MonthOf(b);
    base::StringToInt(a, &day->day);
    base::StringToInt(c, &day->year);
    re2::RE2::Replace(text, Pattern(kDayFirst), " ");
    return true;
  }
  constexpr char kToday[] = "(^| )(today|сегодня|heute|hoy|danas|данас)( |,|$)";
  constexpr char kTomorrow[] =
      "(^| )(tomorrow|завтра|morgen|mañana|sutra|сутра)( |,|$)";
  re2::RE2::Replace(text, Pattern(kToday), " ");
  day->shift = re2::RE2::Replace(text, Pattern(kTomorrow), " ") ? 1 : 0;
  return true;
}

// Whether `text` is one of the names in "a|b|c".
bool OneOf(std::string_view text, std::string_view names) {
  while (!names.empty()) {
    const size_t bar = names.find('|');
    if (text == names.substr(0, bar)) {
      return true;
    }
    names = bar == std::string_view::npos ? "" : names.substr(bar + 1);
  }
  return false;
}

// The zone that the words mean; empty if none for sure. `offset` is taken
// from "GMT+8" and "+03:00".
std::string ZoneOf(std::string_view words,
                   bool half,
                   bool glued,
                   const Context& context) {
  std::string text(Strip(words));
  // "eastern time (et)"
  if (const size_t bracket = text.find(" ("); bracket != std::string::npos) {
    const std::string first =
        ZoneOf(text.substr(0, bracket), half, false, context);
    const std::string second =
        ZoneOf(text.substr(bracket + 2), half, false, context);
    return first.empty() || second.starts_with("GMT") ? second : first;
  }
  std::string sign, hours, minutes;
  const std::string raw(Trim(words));
  if (re2::RE2::FullMatch(raw,
                          Pattern("\\(?(?:utc|gmt|мск|msk) ?([+−-]) ?(\\d{1,2})"
                                  "(?::?(\\d{2}))?(?: ?h)?\\)?\\.?"),
                          &sign, &hours, &minutes) ||
      (glued && re2::RE2::FullMatch(raw, Pattern("([+−-])(\\d{2}):?(\\d{2})"),
                                    &sign, &hours, &minutes))) {
    int h = 0;
    int m = 0;
    base::StringToInt(hours, &h);
    base::StringToInt(minutes, &m);
    int all = (h * 60 + m) * (sign == "+" ? 1 : -1);
    if (raw.contains("мск") || raw.contains("msk")) {
      all += 180;
    }
    if (std::abs(all) > 14 * 60 || m > 59) {
      return std::string();
    }
    return base::StringPrintf("GMT%c%02d:%02d", all < 0 ? '-' : '+',
                              std::abs(all) / 60, std::abs(all) % 60);
  }
  if (HasDigit(text)) {
    return std::string();
  }
  for (const Zone& each : kShort) {
    if (OneOf(text, each.names)) {
      return each.id;
    }
  }
  if (text == "cst" && half) {
    return "GMT-06:00";
  }
  if (text == "bst" &&
      (context.page_language == "en-GB" || context.host.ends_with(".uk"))) {
    return "GMT+01:00";
  }
  // "по московскому времени", "Beijing time", "hora de Madrid"
  static const base::NoDestructor<re2::RE2> kAround(
      "^(?:по местному времени в |по времени |время в |по |в |in |at |"
      "hora local de |ortszeit |hora de |hora del |hora |po |u |у |nach |time "
      "in )?"
      "(?:местному времени )?(.+?)"
      "(?: standard time| daylight time| summer time| local time| time|"
      "er zeit| ortszeit| zeit|времени| времени| время| vremenu| vremena|"
      " vreme| времену| време)?$");
  std::string place;
  if (!re2::RE2::FullMatch(text, *kAround, &place)) {
    return std::string();
  }
  for (const Zone& each : kShort) {
    if (OneOf(place, each.names)) {
      return each.id;
    }
  }
  for (const Zone& each : kPlaces) {
    std::string_view names = each.names;
    while (!names.empty()) {
      const size_t bar = names.find('|');
      const std::string_view name = names.substr(0, bar);
      names = bar == std::string_view::npos ? "" : names.substr(bar + 1);
      if (!place.starts_with(name)) {
        continue;
      }
      // Only an ending of the same word may follow: "москв" + "е".
      const std::string_view ending =
          std::string_view(place).substr(name.size());
      const size_t letters = base::UTF8ToUTF16(ending).size();
      const bool cyrillic = !name.empty() && (name[0] & 0x80);
      if (ending.empty() ||
          (letters <= (cyrillic ? 6 : 4) && !ending.contains(' ') &&
           !ending.contains(',') && (cyrillic || name.size() > 3))) {
        return each.id;
      }
    }
  }
  return std::string();
}

struct Moment {
  int hour = 0;
  int minute = 0;
};

// The hour of a clock with AM and PM.
bool ToFullDay(Moment* moment, std::string_view half) {
  if (moment->minute > 59 || moment->hour > 24 ||
      (moment->hour == 24 && moment->minute > 0)) {
    return false;
  }
  if (half.empty()) {
    return true;
  }
  if (moment->hour < 1 || moment->hour > 12) {
    return false;
  }
  moment->hour = moment->hour % 12 + (half[0] == 'p' ? 12 : 0);
  return true;
}

}  // namespace

std::optional<Found> ReadTime(std::string_view original,
                              const Context& context) {
  if (original.size() > 120 || !HasDigit(original)) {
    return std::nullopt;
  }
  std::string text = Lower(original);
  constexpr char kHalf[] = "[ap]\\.? ?m\\b\\.?";
  const bool half =
      re2::RE2::PartialMatch(text, Pattern("\\d ?[ap]\\.? ?m\\b"));
  Day day;
  if (!TakeDay(&text, context, half, &day)) {
    return std::nullopt;
  }
  for (std::string_view name : base::SplitStringPiece(
           kWeekdays, "|", base::KEEP_WHITESPACE, base::SPLIT_WANT_ALL)) {
    // At the beginning or after a comma, and never the only word.
    if (text.starts_with(name) && text.size() > name.size() &&
        std::string_view(" ,.").find(text[name.size()]) !=
            std::string_view::npos) {
      text.erase(0, name.size());
      break;
    }
  }

  static const base::NoDestructor<re2::RE2> kClock(base::StrCat(
      {"^(.*?)(?:^|[ (,:]|(?:at|um|в|a las|u|у) )",
       "(\\d{1,2})(?:[:.](\\d{2}))?(?::\\d{2}(?:\\.\\d+)?)? ?(", kHalf, ")?",
       "(?: ?(?:-|to|до|bis|do|a) ?(\\d{1,2})(?:[:.](\\d{2}))? ?(", kHalf,
       ")?)?", "( ?(?:uhr|ч\\.?|час(?:а|ов)?|h|hrs|часова|časova|sati|horas))?",
       "(z|(?:[^\\p{L}].*)?)$"}));
  std::string before, h1, m1, half1, h2, m2, half2, clock, after;
  // The dash of "10-12" must not take the minus of "10:00 -05:00".
  if (!re2::RE2::FullMatch(text, *kClock, &before, &h1, &m1, &half1, &h2, &m2,
                           &half2, &clock, &after)) {
    return std::nullopt;
  }
  // "15 UTC" may be anything; "15:00", "3 PM" and "15 Uhr" are times.
  const bool sure = !m1.empty() || !half1.empty() || !clock.empty() ||
                    (!h2.empty() && (!half2.empty() || !m2.empty()));
  if (!sure) {
    return std::nullopt;
  }
  Moment from;
  Moment to;
  base::StringToInt(h1, &from.hour);
  base::StringToInt(m1, &from.minute);
  base::StringToInt(h2, &to.hour);
  base::StringToInt(m2, &to.minute);
  if (!ToFullDay(&from, half1.empty() ? half2 : half1) ||
      (!h2.empty() && !ToFullDay(&to, half2.empty() ? half1 : half2))) {
    return std::nullopt;
  }

  // The zone is after the time or, less often, before it.
  const std::string_view left = Strip(before);
  const std::string_view right = Strip(after);
  const bool glued = !after.empty() && after[0] != ' ';
  std::string zone =
      right.empty() ? std::string() : ZoneOf(after, half, glued, context);
  bool whole = left.empty();
  if (zone.empty()) {
    if (!right.empty() || left.empty()) {
      return std::nullopt;
    }
    zone = ZoneOf(before, half, false, context);
    whole = true;
  }
  if (zone.empty() || (!whole && (CountWords(left) > 3 || HasDigit(left)))) {
    return std::nullopt;
  }

  const std::unique_ptr<icu::TimeZone> there(
      icu::TimeZone::createTimeZone(icu::UnicodeString::fromUTF8(zone)));
  const std::unique_ptr<icu::TimeZone> here(icu::TimeZone::createDefault());
  UErrorCode status = U_ZERO_ERROR;
  icu::GregorianCalendar calendar(*there, status);
  calendar.setTime(context.now.InMillisecondsFSinceUnixEpoch(), status);
  if (U_FAILURE(status)) {
    return std::nullopt;
  }
  const int this_year = calendar.get(UCAL_YEAR, status);
  const bool dated = day.day > 0;
  if (!dated) {
    calendar.add(UCAL_DATE, day.shift, status);
    day.year = calendar.get(UCAL_YEAR, status);
    day.month = calendar.get(UCAL_MONTH, status) + 1;
    day.day = calendar.get(UCAL_DATE, status);
  } else if (day.year == 0) {
    // The nearest such day: in December "January 5" is in the next year.
    const int month = calendar.get(UCAL_MONTH, status) + 1;
    day.year = this_year + (day.month - month < -6  ? 1
                            : day.month - month > 6 ? -1
                                                    : 0);
  }
  if (day.month < 1 || day.month > 12 || day.day < 1 || day.day > 31 ||
      day.year < 1970 || day.year > 2100) {
    return std::nullopt;
  }

  Found found;
  found.kind = Kind::kTime;
  found.whole = whole;
  std::string first_date;
  for (int i = 0; i < (h2.empty() ? 1 : 2); ++i) {
    const Moment& moment = i ? to : from;
    calendar.clear();
    calendar.setLenient(false);
    calendar.set(day.year, day.month - 1, day.day, moment.hour % 24,
                 moment.minute, 0);
    double time = calendar.getTime(status);
    if (U_FAILURE(status)) {
      return std::nullopt;
    }
    const bool next_day =
        moment.hour == 24 ||
        (i && to.hour * 60 + to.minute < from.hour * 60 + from.minute);
    time += next_day ? 86400000. : 0;
    int32_t raw = 0;
    int32_t summer = 0;
    int32_t offset_there = 0;
    there->getOffset(time, false, raw, summer, status);
    offset_there = raw + summer;
    here->getOffset(time, false, raw, summer, status);
    if (U_FAILURE(status) || raw + summer == offset_there) {
      return std::nullopt;  // The same time as here.
    }
    icu::GregorianCalendar local(*here, status);
    local.setTime(time, status);
    const int year = local.get(UCAL_YEAR, status);
    const int month = local.get(UCAL_MONTH, status) + 1;
    const int date = local.get(UCAL_DATE, status);
    const std::string written =
        base::StringPrintf("%04d-%02d-%02d", year, month, date);
    const std::string hours =
        base::StringPrintf("%02d:%02d", local.get(UCAL_HOUR_OF_DAY, status),
                           local.get(UCAL_MINUTE, status));
    const base::Time shown = base::Time::FromMillisecondsSinceUnixEpoch(time);
    if (i == 0) {
      first_date = written;
      found.plain = written + " " + hours;
      found.text = base::TimeFormatTimeOfDay(shown);
      if (dated || date != day.day || day.shift) {
        found.text += u", " + base::TimeFormatShortDate(shown);
      }
    } else {
      found.plain += "-" + hours;
      const size_t comma = found.text.find(u", ");
      const std::u16string end =
          std::u16string(u"–") + base::TimeFormatTimeOfDay(shown);
      if (comma == std::u16string::npos) {
        found.text += end;
      } else {
        found.text.insert(comma, end);
      }
    }
  }
  return found;
}

}  // namespace vela::selection
