// Part of Vela.

#include <algorithm>
#include <cmath>
#include <iterator>

#include "base/i18n/number_formatting.h"
#include "base/no_destructor.h"
#include "base/strings/strcat.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_split.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "vela/selection/scan.h"

namespace vela::selection {
namespace {

constexpr char kCodes[] =
    "AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND "
    "BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF "
    "DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD "
    "HNL HRK HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW "
    "KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU "
    "MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR "
    "PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP "
    "STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS "
    "VES VND VUV WST XAF XCD XOF XPF YER ZAR ZMW";
// These are also ordinary words when they are not in capitals.
constexpr char kLowerCodes[] =
    "usd eur gbp chf rsd rub czk pln huf uah kzt jpy cny sek nok dkk aud cad "
    "nzd bam";

// Marked with '?': several countries call their money so. The page or the
// region has to tell which one is meant.
struct Name {
  const char* code;
  const char* names;
};
constexpr Name kNames[] = {
    {"USD?",
     "$|dollar|dollars|bucks|доллар|доллара|долларов|доллары|долл|dollara|"
     "dolar|dolara|dolari|долар|долара|долари|dólar|dólares"},
    {"USD",
     "US$|U.S. dollars|US dollar|US dollars|US-Dollar|доллар США|"
     "доллара США|долларов США|доллары США|американских долларов|"
     "американских доллара|american dollars|dólares estadounidenses|"
     "dólares americanos|američkih dolara|америчких долара"},
    {"EUR", "€|euro|euros|евро|evro|evra|evri|eura|евра|еври"},
    {"GBP",
     "£|pounds sterling|pound sterling|british pounds|фунтов стерлингов|"
     "фунта стерлингов|фунт стерлингов|pfund sterling|libras esterlinas|"
     "britanskih funti|британских фунти|quid"},
    {"JPY", "円|yen|иен|иены|иена|йен|йены|yenes|jena|јена|JP¥"},
    {"CNY", "元|yuan|renminbi|RMB|юаней|юаня|юань|yuanes|juana|јуана|CN¥|rmb"},
    {"JPY?", "¥"},
    {"RUB",
     "₽|руб|рублей|рубля|рубль|рубли|р|ruble|rubles|rubel|rublos|rublo|"
     "rubalja|rublje|rublja|рубаља|рубље|рубља|российских рублей"},
    {"BYN", "белорусских рублей|белорусского рубля|бел руб|Br"},
    {"RSD",
     "dinar|dinara|dinari|dinars|dinares|dinare|din|динар|динара|динаров|"
     "динары|динари|дин|serbian dinar|serbian dinars|srpskih dinara|"
     "српских динара|сербских динаров|сербских динара|serbische dinar|"
     "dinares serbios|РСД"},
    {"BAM",
     "konvertibilnih maraka|konvertibilna marka|конвертибилних марака|"
     "конвертируемых марок|convertible marks|maraka|марака|КМ"},
    {"UAH", "₴|грн|гривен|гривны|гривна|гривень|гривні|hryvnia|hryvnias"},
    {"KZT", "₸|тенге|теңге|tenge"},
    {"TRY",
     "₺|турецких лир|турецкие лиры|turkish lira|turkish liras|"
     "türkische lira|liras turcas|turskih lira|турских лира|TL"},
    {"ILS", "₪|shekels|shekel|шекелей|шекеля|шекель|schekel"},
    {"INR", "₹|rupees|рупий|рупии|rupien|rupias|Rs"},
    {"KRW", "₩|원|won|вон"},
    {"VND", "₫|dong|донгов"},
    {"THB", "฿|baht|бат|батов"},
    {"GEL", "₾|lari|лари"},
    {"AMD", "֏|драмов|драма|dram"},
    {"AZN", "₼|манатов|manat"},
    {"PLN", "zł|zloty|zlotys|złoty|złotych|злотых|злотый|злотых|zlota|złote"},
    {"CZK", "Kč|kč|czech koruna|чешских крон|čeških kruna|tschechische kronen"},
    {"HUF", "Ft|forint|forints|форинтов|форинта|forinti|форинти"},
    {"RON", "lei|леев|леи|leja|leu"},
    {"BGN", "лв|лева|левов|leva"},
    {"HRK", "kn|kuna|куна"},
    {"MKD", "македонских динаров|македонски денари|денари|ден"},
    {"CHF",
     "Fr|SFr|sFr|swiss francs|swiss franc|швейцарских франков|франков|франка|"
     "франк|Franken|schweizer franken|francos suizos|švajcarskih franaka|"
     "швајцарских франака|franaka|франака"},
    {"SEK", "swedish kronor|swedish krona|шведских крон|schwedische kronen"},
    {"NOK", "norwegian kroner|норвежских крон|norwegische kronen"},
    {"DKK", "danish kroner|датских крон|dänische kronen"},
    {"kr", "kr|kronor|kroner|крон|kronen|kruna|coronas"},
    {"CAD", "C$|CA$|CAD$|canadian dollars|канадских долларов"},
    {"AUD", "A$|AU$|australian dollars|австралийских долларов"},
    {"NZD", "NZ$|новозеландских долларов|new zealand dollars"},
    {"HKD", "HK$|hong kong dollars|гонконгских долларов"},
    {"SGD", "S$|SG$|singapore dollars|сингапурских долларов"},
    {"TWD", "NT$"},
    {"BRL", "R$|reais|reales brasileños"},
    {"MXN", "MX$|mexican pesos|pesos mexicanos"},
    {"PHP", "₱"},
    {"NGN", "₦"},
    {"AED", "dirhams|дирхамов|дирхама|дирхам"},
};

struct Region {
  const char* region;
  const char* currency;
};
constexpr Region kRegions[] = {
    {"US", "USD"}, {"RS", "RSD"}, {"RU", "RUB"}, {"BY", "BYN"}, {"UA", "UAH"},
    {"KZ", "KZT"}, {"GB", "GBP"}, {"CH", "CHF"}, {"LI", "CHF"}, {"BA", "BAM"},
    {"MK", "MKD"}, {"AL", "ALL"}, {"HU", "HUF"}, {"RO", "RON"}, {"PL", "PLN"},
    {"CZ", "CZK"}, {"SE", "SEK"}, {"NO", "NOK"}, {"DK", "DKK"}, {"IS", "ISK"},
    {"TR", "TRY"}, {"GE", "GEL"}, {"AM", "AMD"}, {"AZ", "AZN"}, {"MD", "MDL"},
    {"KG", "KGS"}, {"UZ", "UZS"}, {"TJ", "TJS"}, {"IL", "ILS"}, {"AE", "AED"},
    {"CN", "CNY"}, {"JP", "JPY"}, {"KR", "KRW"}, {"IN", "INR"}, {"TH", "THB"},
    {"VN", "VND"}, {"ID", "IDR"}, {"MY", "MYR"}, {"SG", "SGD"}, {"HK", "HKD"},
    {"TW", "TWD"}, {"PH", "PHP"}, {"AU", "AUD"}, {"NZ", "NZD"}, {"CA", "CAD"},
    {"MX", "MXN"}, {"BR", "BRL"}, {"AR", "ARS"}, {"CL", "CLP"}, {"CO", "COP"},
    {"PE", "PEN"}, {"UY", "UYU"}, {"ZA", "ZAR"}, {"EG", "EGP"}, {"NG", "NGN"},
    {"SA", "SAR"}, {"QA", "QAR"}, {"PK", "PKR"}, {"LK", "LKR"}, {"MA", "MAD"},
    {"TN", "TND"}, {"EC", "USD"}, {"SV", "USD"}, {"PA", "USD"},
};

struct Scale {
  const char* names;
  double factor;
};
constexpr Scale kScales[] = {
    {"k|K|thousand|тыс|тысяч|тысячи|тысяча|Tsd|tausend|mil|hiljada|hiljade|"
     "хиљада|хиљаде|hilj",
     1e3},
    {"M|m|mn|mln|million|millions|млн|миллион|миллиона|миллионов|Mio|Millionen|"
     "millones|millones de|millón de|miliona|milion|милиона|мил|милион",
     1e6},
    {"B|bn|bln|billion|billions|млрд|миллиард|миллиарда|миллиардов|Mrd|"
     "Milliarden|mil millones|mil millones de|milijardi|milijarde|milijarda|"
     "милијарди|милијарде",
     1e9},
    {"trillion|трлн|триллионов|Billionen|billones|billones de", 1e12},
};

const Words<std::string>& Currencies() {
  static const base::NoDestructor<Words<std::string>> words([] {
    Words<std::string> all;
    for (const std::string& code : KnownCurrencies()) {
      all.Add(code, code);
    }
    for (const std::string& code :
         base::SplitString(kLowerCodes, " ", base::TRIM_WHITESPACE,
                           base::SPLIT_WANT_NONEMPTY)) {
      all.Add(code, base::ToUpperASCII(code));
    }
    for (const Name& each : kNames) {
      std::string_view names = each.names;
      while (!names.empty()) {
        const size_t bar = names.find('|');
        all.Add(Key(names.substr(0, bar)), each.code);
        // "Dollar" is found as "dollar".
        names = bar == std::string_view::npos ? "" : names.substr(bar + 1);
      }
    }
    return all;
  }());
  return *words;
}

const Words<double>& Scales() {
  static const base::NoDestructor<Words<double>> words([] {
    Words<double> all;
    for (const Scale& each : kScales) {
      all.Add(each.names, each.factor);
      all.Add(Lower(each.names), each.factor);
    }
    return all;
  }());
  return *words;
}

// "$20" and "EUR 20", but not "Euro 2024", "TOP 10" or "PHP 8.3".
bool MayStandAhead(std::string_view name, std::string_view code) {
  constexpr std::string_view kWordCodes[] = {
      "ALL", "TOP", "PHP", "COP", "CUP", "MOP", "TRY", "MAD", "PEN",
      "GEL", "LAK", "SOS", "BOB", "CVE", "STN", "AMD", "SCR", "LSL",
      "MUR", "SLE", "BAM", "CDF", "GIP", "MGA", "ERN", "SHP"};
  if (name == code) {
    return !std::ranges::contains(kWordCodes, code);
  }
  constexpr std::string_view kShort[] = {"kr",  "kr.", "Rs",  "Rs.",
                                         "Fr.", "SFr", "sFr", "SFr."};
  return CountWords(name) == 0 || name.contains('$') ||
         std::ranges::contains(kShort, name);
}

// "shop.co.uk" -> "GB", "" for .com and the like.
std::string RegionOfHost(std::string_view host) {
  const size_t dot = host.rfind('.');
  if (dot == std::string_view::npos || host.size() - dot != 3) {
    return std::string();
  }
  const std::string end = base::ToUpperASCII(host.substr(dot + 1));
  return end == "UK" ? "GB" : end;
}

// Settles the names that several countries use. Empty: it stays unknown.
std::string Settle(const std::string& code, const Context& context) {
  const std::string local = RegionOfHost(context.host);
  const std::string money =
      local.empty() ? std::string() : CurrencyOfRegion(local);
  const std::string language =
      context.page_language.substr(0, context.page_language.find('-'));
  if (code == "USD?") {
    constexpr const char* kDollars[] = {"CAD", "AUD", "NZD", "HKD",
                                        "SGD", "TWD", "MXN", "ARS",
                                        "CLP", "COP", "UYU"};
    return std::ranges::contains(kDollars, money) ? money : "USD";
  }
  if (code == "JPY?") {
    return language == "zh" || money == "CNY" ? "CNY" : "JPY";
  }
  if (code == "kr") {
    for (const char* each : {"SEK", "NOK", "DKK", "ISK", "CZK"}) {
      if (money == each) {
        return money;
      }
    }
    return language == "sv"                                           ? "SEK"
           : language == "nb" || language == "no" || language == "nn" ? "NOK"
           : language == "da"                                         ? "DKK"
           : language == "is"                                         ? "ISK"
                                                                      : "";
  }
  return code;
}

}  // namespace

const std::vector<std::string>& KnownCurrencies() {
  static const base::NoDestructor<std::vector<std::string>> codes(
      base::SplitString(kCodes, " ", base::TRIM_WHITESPACE,
                        base::SPLIT_WANT_NONEMPTY));
  return *codes;
}

std::string CurrencyOfRegion(std::string_view region) {
  const auto* found = std::ranges::find(kRegions, region, &Region::region);
  return found == std::end(kRegions) ? "EUR" : found->currency;
}

std::u16string ShowMoney(double value, const std::string& currency) {
  constexpr const char* kWhole[] = {"JPY", "KRW", "VND", "CLP", "ISK", "IDR",
                                    "HUF", "PYG", "XOF", "XAF", "UGX"};
  int digits = std::ranges::contains(kWhole, currency) ? 0 : 2;
  const double size = std::abs(value);
  if (size >= 1e5) {
    digits = 0;
  } else if (size > 0 && size < 0.1) {
    digits = std::min(8, 1 - static_cast<int>(std::floor(std::log10(size))));
  }
  const double unit = std::pow(10, digits);
  const bool round = std::round(value * unit) / unit == std::round(value);
  return base::StrCat({base::FormatDouble(value, round ? 0 : digits), u"\u00A0",
                       base::ASCIIToUTF16(currency)});
}

std::optional<Found> ReadMoney(std::string_view text, const Context& context) {
  const std::optional<Value> value = ReadValue(text, false);
  if (!value) {
    return std::nullopt;
  }
  std::string_view before = value->before;
  std::string_view after = value->after;
  double scale = 1;
  std::string code;
  std::string_view rest = Trim(after);
  // "49,- €"
  for (std::string_view dash : {",-", ".-"}) {
    if (rest.starts_with(dash)) {
      rest = Trim(rest.substr(dash.size()));
    }
  }

  // Money before the number: "$349", "EUR 20".
  std::string_view front = Trim(before);
  const bool negative = front.ends_with('-');
  if (negative) {
    front.remove_suffix(1);  // "-$5" has the sign before, "$-5" here.
  }
  std::optional<Match<std::string>> ahead = Currencies().AtEnd(front);
  if (ahead && !MayStandAhead(front.substr(front.size() - ahead->length),
                              ahead->meaning)) {
    ahead.reset();
  }
  std::optional<Match<double>> size = Scales().AtStart(rest);
  // "5 m" is not five millions of nothing.
  const auto currency_after = [&](std::string_view tail) {
    return Currencies().AtStart(Trim(tail));
  };
  std::optional<Match<std::string>> behind = currency_after(rest);
  if (size) {
    const std::string_view tail = rest.substr(size->length);
    const std::string_view next = tail.starts_with('.') ? tail.substr(1) : tail;
    if (std::optional<Match<std::string>> later = currency_after(next)) {
      if (!behind || behind->length < size->length) {
        behind = later;
        scale = size->meaning;
        rest = Trim(next);
      }
    } else if (ahead && !behind) {
      scale = size->meaning;
      rest = Trim(next);
    }
  }
  if (behind) {
    code = Settle(behind->meaning, context);
    // "200 cad drawings"
    const std::string_view name = Trim(rest.substr(0, behind->length));
    const bool drawing = name.size() == 3 &&
                         base::ToUpperASCII(name) == behind->meaning &&
                         name != behind->meaning;
    rest = rest.substr(behind->length);
    if (drawing && CountWords(rest) > 0) {
      return std::nullopt;
    }
    if (ahead) {
      // "$20 CAD" is fine: the code knows better. "€20 USD" is a mistake.
      if (ahead->meaning.back() != '?' && ahead->meaning != behind->meaning) {
        return std::nullopt;
      }
      front = Trim(front.substr(0, front.size() - ahead->length));
    }
  } else if (ahead) {
    code = Settle(ahead->meaning, context);
    front = Trim(front.substr(0, front.size() - ahead->length));
  } else if (rest.starts_with("¢")) {
    code = "USD";
    scale = 0.01;
    rest = rest.substr(std::string_view("¢").size());
  } else if (rest.starts_with("KM") && !IsLetterAt(rest, 2)) {
    // "200 KM" are marks only where marks are the money.
    if (RegionOfHost(context.host) != "BA" &&
        !context.page_language.starts_with("bs")) {
      return std::nullopt;
    }
    code = "BAM";
    rest = rest.substr(2);
  }
  if (code.empty() || value->shape == Value::Shape::kSizes ||
      (!ahead && IsLetterBefore(value->before, value->before.size()))) {
    return std::nullopt;
  }

  const char mark = DecimalMark(context.page_language);
  Found found;
  found.kind = Kind::kMoney;
  // "$9.99/month", "49,90 € inkl. MwSt."
  std::string_view more = Trim(rest);
  if (more.starts_with('/')) {
    more = Trim(more.substr(1));
  }
  if (!HasDigit(more) && CountWords(front) <= 1 && CountWords(more) == 2) {
    more = "";
    found.whole = false;
    if (!IsLabel(front, "", &found.whole)) {
      return std::nullopt;
    }
    found.whole = false;
  } else if (!IsLabel(front, more, &found.whole)) {
    return std::nullopt;
  }
  for (size_t i = 0; i < value->numbers.size(); ++i) {
    double number = value->numbers[i];
    if (value->ambiguous && value->fractions[i] != number) {
      // Prices do not have three digits after the mark, only "1.250 million".
      const bool decimal = mark && text.find(mark, value->before.size()) !=
                                       std::string_view::npos;
      // Dinars and the like are written with a dot in all languages.
      constexpr std::string_view kDotted[] = {"RSD", "BAM", "MKD", "TRY",
                                              "BRL", "IDR", "VND", "CLP",
                                              "COP", "ARS", "ISK"};
      if (scale > 1 ? !mark
                    : decimal && mark == '.' &&
                          !std::ranges::contains(kDotted, code)) {
        return std::nullopt;
      }
      number = scale > 1 && decimal ? value->fractions[i] : number;
    }
    found.amounts.push_back(number * scale * (negative ? -1 : 1));
    if (!std::isfinite(number) || std::abs(number * scale) > 1e15) {
      return std::nullopt;
    }
    found.plain += (i ? "-" : "") + base::NumberToString(found.amounts.back());
  }
  if (found.amounts[0] == 0) {
    return std::nullopt;
  }
  found.currency = code;
  found.plain += " " + code;
  return found;
}

}  // namespace vela::selection
