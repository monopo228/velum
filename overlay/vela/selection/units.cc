// Part of Vela.

#include <algorithm>
#include <cmath>
#include <iterator>

#include "base/i18n/rtl.h"
#include "base/memory/raw_ptr.h"
#include "base/no_destructor.h"
#include "base/strings/strcat.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/utf_string_conversions.h"
#include "vela/selection/scan.h"

namespace vela::selection {
namespace {

enum class Of {
  kLength,
  kTemperature,
  kMass,
  kVolume,
  kSpeed,
  kPressure,
  kPower,
  kFlow,
  kEnergy,
  kArea,
  kData,
  kRate,
};

struct Unit {
  const char* sign;
  const char* russian;  // The sign in Russian texts, null if the same.
  Of of;
  double size;  // In the basic unit of its kind.
  const char* names;
  // Found only if nothing else is selected: "in" is also a word.
  const char* weak = "";
};

// Basic units: m, K, g, l, m/s, Pa, W, m3/s, J, m2, byte, byte/s.
constexpr Unit kUnits[] = {
    {"mm", "мм", Of::kLength, 1e-3, "mm|мм|millimeters|millimetres"},
    {"cm", "см", Of::kLength, 1e-2, "cm|см|centimeters|centimetres"},
    {"m", "м", Of::kLength, 1, "meters|metres|метров|метра|metara", "m|м"},
    {"km", "км", Of::kLength, 1e3,
     "km|км|kilometers|kilometres|kilometer|километров|километра|kilometara"},
    {"in", "дюйм.", Of::kLength, 0.0254,
     "inch|inches|дюйм|дюйма|дюймов|дюймы|Zoll|zoll|pulgada|pulgadas|inč|inča|"
     "inči|инч|инча|инчи|palac|palaca",
     "in|\"|''"},
    {"ft", "фут.", Of::kLength, 0.3048,
     "ft|foot|feet|фут|фута|футов|футы|Fuß|fuß|pie|pies|stopa|stopâ|стопа",
     "'"},
    {"yd", "ярд.", Of::kLength, 0.9144,
     "yd|yds|yard|yards|ярд|ярда|ярдов|ярды|yarda|yardas|jard|jardi|jarda|"
     "јард|јарди|јарда"},
    {"mi", "миль", Of::kLength, 1609.344,
     "mi|mile|miles|миля|мили|миль|Meile|Meilen|meile|meilen|milla|millas|"
     "milja|milje|миља|миље"},
    {"nmi", "мор. миль", Of::kLength, 1852,
     "nmi|NM|nautical mile|nautical miles|морских миль|морская миля|"
     "морские мили|морской мили|Seemeilen|seemeilen|millas náuticas|"
     "nautičkih milja|наутичких миља"},

    {"°C", nullptr, Of::kTemperature, 1,
     "°C|℃|degrees celsius|deg C|градусов цельсия|градуса цельсия|°С|"
     "grad celsius|grados celsius|stepeni celzijusa|степени целзијуса|"
     "celsius"},
    {"°F", nullptr, Of::kTemperature, 2,
     "°F|℉|degrees fahrenheit|deg F|fahrenheit|градусов по фаренгейту|"
     "градуса по фаренгейту|градусов фаренгейта|градуса фаренгейта|"
     "по фаренгейту|° по фаренгейту|grad fahrenheit|grados fahrenheit|"
     "stepeni farenhajta|farenhajta|степени фаренхајта|фаренхајта|"
     "stepeni fahrenheita",
     "F"},
    {"K", "К", Of::kTemperature, 3,
     "kelvin|kelvins|кельвин|кельвина|кельвинов|kelvina|келвина", "K"},

    {"mg", "мг", Of::kMass, 1e-3, "mg|мг"},
    {"g", "г", Of::kMass, 1, "grams|gram|граммов|грамма|грамм|grama", "g|г"},
    {"kg", "кг", Of::kMass, 1e3,
     "kg|кг|kilograms|kilogram|kilos|килограммов|килограмма|kilograma"},
    {"t", "т", Of::kMass, 1e6, "tonnes|tonne|metric tons|тонн|тонны|tona",
     "t|т"},
    {"oz", "унц.", Of::kMass, 28.349523125,
     "oz|ounce|ounces|унция|унции|унций|Unze|Unzen|unzen|onza|onzas|unca|unce|"
     "унца|унце|унци|unci"},
    {"lb", "фунт.", Of::kMass, 453.59237,
     "lb|lbs|pound|pounds|фунт|фунта|фунтов|фунты|libra|libras|funta|"
     "funte|funti|фунта|фунте|фунти"},
    {"st", "стоун", Of::kMass, 6350.29318, "stone|stones|стоунов|стоуна"},
    {"short ton", "кор. т", Of::kMass, 907184.74, "short ton|short tons"},
    {"long ton", "дл. т", Of::kMass, 1016046.9088, "long ton|long tons"},

    {"ml", "мл", Of::kVolume, 1e-3, "ml|mL|мл"},
    {"l", "л", Of::kVolume, 1,
     "liters|litres|liter|litre|литров|литра|litara|litros", "l|L|л"},
    {"m³", "м³", Of::kVolume, 1e3,
     "m3|м3|cubic meters|cubic metres|кубометров|кубических метров|куб м"},
    {"US gal", "амер. гал.", Of::kVolume, 3.785411784,
     "gal|gallon|gallons|US gal|US gallon|US gallons|галлон|галлона|галлонов|"
     "Gallone|Gallonen|gallonen|galón|galones|galon|galona|галон|галона"},
    {"imp gal", "брит. гал.", Of::kVolume, 4.54609,
     "imp gal|UK gal|UK gallon|UK gallons|imperial gallon|imperial gallons|"
     "британских галлонов|imperial gal"},
    {"US qt", "амер. кварт", Of::kVolume, 0.946352946,
     "qt|quart|quarts|кварт|кварты|кварта"},
    {"US pt", "амер. пинт", Of::kVolume, 0.473176473,
     "pint|pints|пинт|пинты|пинта"},
    {"imp pt", "брит. пинт", Of::kVolume, 0.56826125,
     "imperial pint|imperial pints|UK pint|UK pints"},
    {"US fl oz", "амер. жидк. унц.", Of::kVolume, 0.0295735295625,
     "fl oz|floz|fluid ounce|fluid ounces|US fl oz|жидких унций|"
     "жидкие унции"},
    {"imp fl oz", "брит. жидк. унц.", Of::kVolume, 0.0284130625,
     "imp fl oz|UK fl oz"},
    {"cups", "чашек", Of::kVolume, 0.2365882365, "cup|cups"},
    {"tbsp", "ст. л.", Of::kVolume, 0.01478676478125,
     "tbsp|tablespoon|tablespoons"},
    {"tsp", "ч. л.", Of::kVolume, 0.00492892159375, "tsp|teaspoon|teaspoons"},
    {"cu ft", "куб. фут.", Of::kVolume, 28.316846592,
     "cu ft|cuft|ft3|cubic foot|cubic feet|кубических футов|кубических фута|"
     "кубический фут|куб футов|kubikfuß|pies cúbicos|kubnih stopa|"
     "кубних стопа"},
    {"cu in", "куб. дюйм.", Of::kVolume, 0.016387064,
     "cu in|in3|cubic inch|cubic inches|кубических дюймов"},
    {"cu yd", "куб. ярд.", Of::kVolume, 764.554857984,
     "cu yd|yd3|cubic yard|cubic yards"},
    {"bbl", "барр.", Of::kVolume, 158.987294928,
     "bbl|barrels of oil|баррелей|барреля|баррель"},

    {"km/h", "км/ч", Of::kSpeed, 1 / 3.6,
     "km/h|kmh|kph|км/ч|км/час|километров в час|км/ х|км/х"},
    {"m/s", "м/с", Of::kSpeed, 1,
     "m/s|м/с|м/сек|m/sec|meters per second|metres per second|"
     "метров в секунду|metara u sekundi|Meter pro Sekunde|metros por segundo"},
    {"mph", "миль/ч", Of::kSpeed, 0.44704,
     "mph|MPH|mi/h|miles per hour|миль в час|миль/ч|миль/час|мили в час|"
     "Meilen pro Stunde|meilen pro stunde|millas por hora|milja na sat|"
     "миља на сат|миља на час"},
    {"ft/s", "фут/с", Of::kSpeed, 0.3048, "ft/s|feet per second"},
    {"kn", "уз.", Of::kSpeed, 1852. / 3600,
     "knot|knots|узел|узла|узлов|Knoten|knoten|nudos|čvorova|čvora|чворова|"
     "чвора",
     "kt|kts|kn|уз"},

    {"Pa", "Па", Of::kPressure, 1, "Pa|Па|pascal|pascals|паскалей|паскаля"},
    {"hPa", "гПа", Of::kPressure, 100, "hPa|гПа|mbar|мбар|millibar"},
    {"kPa", "кПа", Of::kPressure, 1e3,
     "kPa|кПа|kpa|кпа|kilopascals|килопаскалей|килопаскаля"},
    {"MPa", "МПа", Of::kPressure, 1e6,
     "MPa|МПа|мпа|megapascals|мегапаскалей|мегапаскаля"},
    {"bar", "бар", Of::kPressure, 1e5, "bar|bars|бар|бара|баров|bara|bares"},
    {"psi", nullptr, Of::kPressure, 6894.757293168,
     "psi|PSI|lbf/in2|pounds per square inch|фунтов на квадратный дюйм"},
    {"atm", "атм", Of::kPressure, 101325,
     "atm|атм|atmospheres|атмосфер|атмосферы|атмосфера"},
    {"mmHg", "мм рт. ст.", Of::kPressure, 133.322387415,
     "mmHg|mm Hg|мм рт ст|мм ртутного столба|torr"},

    {"W", "Вт", Of::kPower, 1, "watts|watt|ватт|vati", "W|Вт"},
    {"kW", "кВт", Of::kPower, 1e3,
     "kW|кВт|kw|квт|kilowatts|kilowatt|киловатт|киловатта|kilovata|kilovati|"
     "киловата|kilovatios"},
    {"MW", "МВт", Of::kPower, 1e6, "MW|МВт|megawatts|мегаватт"},
    {"hp", "мех. л. с.", Of::kPower, 745.699871582,
     "hp|HP|bhp|horsepower|horse power"},
    {"PS", "л. с.", Of::kPower, 735.49875,
     "PS|л с|лс|лошадиных сил|лошадиные силы|лошадиной силы|KS|КС|ks|кс|CV|cv|"
     "Pferdestärken|pferdestärken|caballos de vapor|caballos|konjskih snaga|"
     "коњских снага|konja|коња"},

    {"m³/h", "м³/ч", Of::kFlow, 1. / 3600,
     "m3/h|м3/ч|м3/час|m3/hr|cubic meters per hour|кубометров в час|"
     "кубических метров в час|m3/sat|cbm/h|м3/х"},
    {"l/min", "л/мин", Of::kFlow, 1. / 60000,
     "l/min|L/min|л/мин|lpm|LPM|liters per minute|litres per minute|"
     "литров в минуту|litara u minuti|litros por minuto|Liter pro Minute"},
    {"l/s", "л/с", Of::kFlow, 1e-3,
     "l/s|L/s|л/с|л/сек|l/sec|liters per second|litres per second|"
     "литров в секунду|litara u sekundi"},
    {"l/h", "л/ч", Of::kFlow, 1. / 3600000,
     "l/h|L/h|л/ч|л/час|литров в час|liters per hour|litres per hour"},
    {"US GPM", "амер. гал/мин", Of::kFlow, 3.785411784e-3 / 60,
     "GPM|gpm|gal/min|gallons per minute|US gpm|US GPM|галлонов в минуту"},
    {"imp GPM", "брит. гал/мин", Of::kFlow, 4.54609e-3 / 60,
     "imp gpm|imp GPM|imperial gallons per minute"},
    {"CFM", "куб. фут/мин", Of::kFlow, 0.028316846592 / 60,
     "CFM|cfm|cubic feet per minute|ft3/min"},

    {"J", "Дж", Of::kEnergy, 1, "joule|joules|Дж|джоулей|джоуля|džula", "J"},
    {"kJ", "кДж", Of::kEnergy, 1e3, "kJ|кДж|kj|кдж|килоджоулей|kilojoules"},
    {"MJ", "МДж", Of::kEnergy, 1e6, "MJ|МДж|мдж|megajoules|мегаджоулей"},
    {"Wh", "Вт·ч", Of::kEnergy, 3600, "Wh|Втч|Вт ч|watt-hours|watt hours"},
    {"kWh", "кВт·ч", Of::kEnergy, 3.6e6,
     "kWh|KWh|kwh|кВтч|кВт ч|квтч|квт ч|кВт*ч|киловатт-часов|киловатт-часа|"
     "kilowatt-hours|kilowatt hours|kilowattstunden|Kilowattstunden|"
     "kilovat-sati|киловат-сати|kilovatios hora"},
    {"MWh", "МВт·ч", Of::kEnergy, 3.6e9, "MWh|МВтч|МВт ч"},
    {"cal", "кал", Of::kEnergy, 4.184, ""},
    {"kcal", "ккал", Of::kEnergy, 4184,
     "kcal|ккал|Kcal|kilocalories|килокалорий|килокалории|Kilokalorien|"
     "kilokalorija|килокалорија|kilocalorías"},
    {"BTU", nullptr, Of::kEnergy, 1055.05585262, "BTU|btu|Btu"},

    {"cm²", "см²", Of::kArea, 1e-4, "cm2|см2|кв см|sq cm"},
    {"m²", "м²", Of::kArea, 1,
     "m2|м2|кв м|sq m|sqm|qm|square meters|square metres|квадратных метров|"
     "kvadratnih metara"},
    {"km²", "км²", Of::kArea, 1e6, "km2|км2|кв км|sq km"},
    {"ha", "га", Of::kArea, 1e4,
     "hectares|hectare|гектаров|гектара|hektar|hektara|Hektar|hectáreas",
     "ha|га"},
    {"sq in", "кв. дюйм.", Of::kArea, 0.00064516,
     "sq in|in2|square inch|square inches|квадратных дюймов|кв дюймов"},
    {"sq ft", "кв. фут.", Of::kArea, 0.09290304,
     "sq ft|sqft|ft2|square foot|square feet|квадратных футов|"
     "квадратных фута|квадратный фут|кв футов|кв фута|sf|Quadratfuß|"
     "quadratfuß|pies cuadrados|kvadratnih stopa|квадратних стопа"},
    {"sq yd", "кв. ярд.", Of::kArea, 0.83612736,
     "sq yd|yd2|square yard|square yards|квадратных ярдов"},
    {"acres", "акр.", Of::kArea, 4046.8564224,
     "ac|acre|acres|акр|акра|акров|Acker|acker|jutara|akra|akera|ари"},
    {"sq mi", "кв. миль", Of::kArea, 2589988.110336,
     "sq mi|mi2|square mile|square miles|квадратных миль|кв миль|"
     "millas cuadradas|kvadratnih milja|Quadratmeilen"},

    {"kB", "КБ", Of::kData, 1e3, "kB|KB|КБ"},
    {"MB", "МБ", Of::kData, 1e6, "MB|МБ|megabytes|мегабайт|мегабайта"},
    {"GB", "ГБ", Of::kData, 1e9,
     "GB|ГБ|Гб|gb|гб|gigabytes|gigabyte|гигабайт|гигабайта|gigabajta"},
    {"TB", "ТБ", Of::kData, 1e12,
     "TB|ТБ|Тб|tb|тб|terabytes|terabyte|терабайт|терабайта|terabajta"},
    {"MiB", "МиБ", Of::kData, 1048576, "MiB|МиБ"},
    {"GiB", "ГиБ", Of::kData, 1073741824, "GiB|ГиБ|gibibytes|гибибайт"},
    {"TiB", "ТиБ", Of::kData, 1099511627776, "TiB|ТиБ|tebibytes|тебибайт"},

    {"kbit/s", "кбит/с", Of::kRate, 125,
     "kbps|Kbps|kbit/s|Kbit/s|kb/s|кбит/с|Кбит/с|кбит/сек|kilobits per second"},
    {"Mbit/s", "Мбит/с", Of::kRate, 125e3,
     "Mbps|mbps|Mbit/s|mbit/s|Mb/s|MBit/s|Мбит/с|мбит/с|Мбит/сек|Мб/с|"
     "мегабит в секунду|мегабита в секунду|megabits per second|"
     "megabit per second|megabita u sekundi|megabits por segundo|"
     "Megabit pro Sekunde"},
    {"Gbit/s", "Гбит/с", Of::kRate, 125e6,
     "Gbps|gbps|Gbit/s|gbit/s|Gb/s|GBit/s|Гбит/с|гбит/с|Гбит/сек|"
     "гигабит в секунду|gigabits per second"},
    {"kB/s", "КБ/с", Of::kRate, 1e3, "kB/s|KB/s|KBps|кБ/с|КБ/с"},
    {"MB/s", "МБ/с", Of::kRate, 1e6,
     "MB/s|MBps|МБ/с|МБ/сек|megabytes per second|мегабайт в секунду|"
     "мегабайта в секунду|megabajta u sekundi|megabytes por segundo"},
    {"GB/s", "ГБ/с", Of::kRate, 1e9, "GB/s|GBps|ГБ/с|гигабайт в секунду"},
    {"MiB/s", "МиБ/с", Of::kRate, 1048576, "MiB/s"},
    {"GiB/s", "ГиБ/с", Of::kRate, 1073741824, "GiB/s"},
};

struct Named {
  raw_ptr<const Unit> unit;
  bool weak;
};

const Words<Named>& Units() {
  static const base::NoDestructor<Words<Named>> words([] {
    Words<Named> all;
    for (const Unit& unit : kUnits) {
      for (bool weak : {false, true}) {
        std::string_view names = weak ? unit.weak : unit.names;
        while (!names.empty()) {
          const size_t bar = names.find('|');
          all.Add(names.substr(0, bar), Named{&unit, weak});
          names = bar == std::string_view::npos ? "" : names.substr(bar + 1);
        }
      }
    }
    return all;
  }());
  return *words;
}

const Unit* Get(std::string_view sign) {
  return std::ranges::find(kUnits, sign, &Unit::sign);
}

double ToBasic(double value, const Unit& unit) {
  if (unit.of != Of::kTemperature) {
    return value * unit.size;
  }
  return unit.size == 1   ? value + 273.15
         : unit.size == 2 ? (value + 459.67) * 5 / 9
                          : value;
}

double FromBasic(double value, const Unit& unit) {
  if (unit.of != Of::kTemperature) {
    return value / unit.size;
  }
  return unit.size == 1   ? value - 273.15
         : unit.size == 2 ? value * 9 / 5 - 459.67
                          : value;
}

// What to show the value in; null if it is clear as it is.
const char* Target(const Unit& unit, double size, bool metric) {
  const std::string_view sign = unit.sign;
  const auto among = [&](std::initializer_list<std::string_view> signs) {
    return std::ranges::contains(signs, sign);
  };
  size = std::abs(size);
  switch (unit.of) {
    case Of::kLength:
      if (among({"mm", "cm", "m", "km"})) {
        return metric         ? nullptr
               : sign == "km" ? "mi"
               : sign == "m"  ? "ft"
                              : "in";
      }
      if (!metric && sign != "nmi") {
        return nullptr;
      }
      if (sign == "in") {
        return size < 0.01 ? "mm" : size < 3 ? "cm" : "m";
      }
      return !metric       ? "mi"
             : size < 0.01 ? "mm"
             : size < 1    ? "cm"
             : size < 1000 ? "m"
                           : "km";
    case Of::kTemperature:
      return metric ? (sign == "°C" ? nullptr : "°C")
                    : (sign == "°F" ? nullptr : "°F");
    case Of::kMass:
      if (among({"mg", "g", "kg", "t"})) {
        return metric || sign == "mg" ? nullptr : sign == "g" ? "oz" : "lb";
      }
      return !metric       ? (sign == "st" ? "lb" : nullptr)
             : size < 1000 ? "g"
             : size < 1e7  ? "kg"
                           : "t";
    case Of::kVolume:
      if (among({"ml", "l", "m³"})) {
        return metric         ? nullptr
               : sign == "ml" ? "US fl oz"
               : sign == "l"  ? "US gal"
                              : "cu ft";
      }
      if (!metric) {
        return sign.starts_with("imp") ? "US gal" : nullptr;
      }
      return sign == "cu ft" || sign == "cu yd" || size >= 1e4 ? "m³"
             : size < 1                                        ? "ml"
                                                               : "l";
    case Of::kSpeed:
      return metric ? (sign == "km/h" ? nullptr : "km/h")
                    : (sign == "mph" || sign == "ft/s" ? nullptr : "mph");
    case Of::kPressure:
      if (!metric) {
        return sign == "psi" ? "bar" : "psi";
      }
      return sign != "bar" ? "bar" : size < 1e6 ? "kPa" : "MPa";
    case Of::kPower:
      return sign == "W" || sign == "MW" ? nullptr
             : sign != "kW"              ? "kW"
             : metric                    ? "PS"
                                         : "hp";
    case Of::kFlow:
      if (!metric) {
        return sign == "US GPM" ? "l/min" : sign == "CFM" ? "m³/h" : "US GPM";
      }
      return sign == "m³/h" ? "l/s" : "m³/h";
    case Of::kEnergy:
      return sign == "kcal"                                  ? "kJ"
             : sign == "kJ"                                  ? "kcal"
             : sign == "MJ" || sign == "BTU"                 ? "kWh"
             : sign == "kWh"                                 ? "MJ"
             : sign == "MWh"                                 ? "MJ"
             : sign == "Wh" || (sign == "J" && size >= 1000) ? "kJ"
                                                             : nullptr;
    case Of::kArea:
      if (among({"cm²", "m²", "km²", "ha"})) {
        return metric          ? nullptr
               : sign == "cm²" ? "sq in"
               : sign == "m²"  ? "sq ft"
               : sign == "ha"  ? "acres"
                               : "sq mi";
      }
      return !metric           ? nullptr
             : sign == "sq mi" ? "km²"
             : sign == "acres" ? "ha"
             : size < 0.1      ? "cm²"
                               : "m²";
    case Of::kData:
      return sign == "GB"    ? "GiB"
             : sign == "TB"  ? "TiB"
             : sign == "GiB" ? "GB"
             : sign == "TiB" ? "TB"
                             : nullptr;
    case Of::kRate:
      return sign == "kbit/s"                       ? "kB/s"
             : sign == "Mbit/s" || sign == "Gbit/s" ? "MB/s"
             : sign == "MB/s" || sign == "MiB/s"    ? "Mbit/s"
             : sign == "GB/s" || sign == "GiB/s"    ? "Gbit/s"
                                                    : "kbit/s";
  }
}

bool IsBritish(const Context& context) {
  return context.page_language == "en-GB" || context.page_language == "en-IE" ||
         context.host.ends_with(".uk") || context.host.ends_with(".ie") ||
         ((context.region == "GB" || context.region == "IE") &&
          context.page_language != "en-US");
}

std::string Plain(double value) {
  if (value == 0) {
    return "0";
  }
  const double unit = std::pow(10, 5 - std::floor(std::log10(std::abs(value))));
  return base::NumberToString(std::round(value * unit) / unit);
}

}  // namespace

std::optional<Found> ReadUnits(std::string_view text, const Context& context) {
  const std::optional<Value> value = ReadValue(text, true);
  if (!value) {
    return std::nullopt;
  }
  std::string_view rest = value->after;
  // "10-inch"
  if (rest.starts_with('-') && IsLetterAt(rest, 1)) {
    rest.remove_prefix(1);
  }
  const bool apart = rest.starts_with(' ');
  rest = Trim(rest);
  const std::optional<Match<Named>> name = Units().AtStart(rest);
  if (!name || IsLetterBefore(value->before, value->before.size())) {
    return std::nullopt;
  }
  const Unit* unit = name->meaning.unit;
  bool weak = name->meaning.weak;
  rest = rest.substr(name->length);
  std::vector<double> numbers = value->numbers;
  if (value->ambiguous) {
    const char mark = DecimalMark(context.page_language);
    if (!mark) {
      return std::nullopt;
    }
    if (text.substr(value->before.size()).find(mark) !=
        std::string_view::npos) {
      numbers = value->fractions;
    }
  }
  if (unit->of != Of::kTemperature &&
      std::ranges::any_of(numbers, [](double each) { return each <= 0; })) {
    return std::nullopt;
  }
  // "5 ft 11 in", 5'11", "6 lb 4 oz"
  bool compound = false;
  const std::string_view sign = unit->sign;
  if (numbers.size() == 1 && (sign == "ft" || sign == "lb" || sign == "st")) {
    std::string_view more = Trim(rest);
    if (more.starts_with(",")) {
      more = Trim(more.substr(1));
    }
    if (const std::optional<Value> small = ReadValue(more, true);
        small && small->before.empty() && small->numbers.size() == 1 &&
        !small->ambiguous) {
      const std::string_view tail = Trim(small->after);
      const std::optional<Match<Named>> second = Units().AtStart(tail);
      const Unit* part = second ? second->meaning.unit : nullptr;
      const double limit = sign == "ft" ? 12 : sign == "lb" ? 16 : 14;
      const std::string_view wanted = sign == "ft"   ? "in"
                                      : sign == "lb" ? "oz"
                                                     : "lb";
      if (part && part->sign == wanted && small->numbers[0] < limit) {
        numbers[0] += small->numbers[0] * part->size / unit->size;
        rest = tail.substr(second->length);
        weak = false;
        compound = true;
      }
    }
  }
  // Seconds of an angle, quotes, "10 F" of a camera: the sign alone is weak.
  // In sizes and with a space where it belongs it is not.
  if (value->shape == Value::Shape::kSizes &&
      (unit->of == Of::kLength && sign != "ft")) {
    weak = false;
  }
  if (value->shape == Value::Shape::kSizes && unit->of != Of::kLength) {
    return std::nullopt;
  }
  Found found;
  found.kind = Kind::kUnit;
  if (!IsLabel(value->before, rest, &found.whole)) {
    return std::nullopt;
  }
  const std::string_view label = Trim(value->before);
  if (weak && !found.whole && !(label.ends_with(':') && Strip(rest).empty())) {
    return std::nullopt;
  }
  // "4K" is a screen.
  if (weak && unit->of == Of::kTemperature && !apart) {
    return std::nullopt;
  }
  // "5' " alone is five minutes as well.
  if (weak && text.substr(value->before.size()).ends_with("'") && !apart &&
      numbers.size() == 1 && sign == "ft" && numbers[0] > 100) {
    return std::nullopt;
  }
  if (IsBritish(context)) {
    unit = sign == "US gal" && !text.contains("US")     ? Get("imp gal")
           : sign == "US pt"                            ? Get("imp pt")
           : sign == "US fl oz" && !text.contains("US") ? Get("imp fl oz")
           : sign == "US GPM" && !text.contains("US")   ? Get("imp GPM")
                                                        : unit;
  }
  const char* name_of_target =
      Target(*unit, ToBasic(std::ranges::max(numbers), *unit), context.metric);
  if (!name_of_target) {
    return std::nullopt;
  }
  if (compound && sign == "ft" && numbers[0] < 8 && context.metric) {
    name_of_target = "cm";  // How tall somebody is.
  }
  const Unit& target = *Get(name_of_target);
  const bool range = value->shape == Value::Shape::kRange;
  const bool russian = base::i18n::GetConfiguredLocale().starts_with("ru");
  for (size_t i = 0; i < numbers.size(); ++i) {
    const double basic = ToBasic(numbers[i], *unit);
    const double result = FromBasic(basic, target);
    // Below the absolute zero; too small to say anything.
    if ((unit->of == Of::kTemperature && basic < 0) || !std::isfinite(result) ||
        std::abs(result) >= 1e12 ||
        (unit->of != Of::kTemperature && result < 0.0005)) {
      return std::nullopt;
    }
    if (i > 0) {
      found.text += range ? u"–" : u" × ";
      found.plain += range ? "-" : " x ";
    }
    const int digits =
        unit->of == Of::kTemperature && std::abs(result) < 100 ? 3 : 4;
    found.text += ShowNumber(result, digits);
    found.plain += Plain(result);
  }
  found.text +=
      u"\u00A0" + base::UTF8ToUTF16(russian && target.russian ? target.russian
                                                              : target.sign);
  found.plain += base::StrCat({" ", target.sign});
  return found;
}

}  // namespace vela::selection
