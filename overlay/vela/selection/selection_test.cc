// Part of Vela. Runs the recogniser over a list of texts:
//   selection_test.exe <cases.json> [language]
// Prints a line of JSON for each. Not a part of the browser, see
// tests/selection.

#include <iostream>
#include <memory>
#include <string>

#include "base/at_exit.h"
#include "base/command_line.h"
#include "base/files/file_path.h"
#include "base/files/file_util.h"
#include "base/i18n/icu_util.h"
#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/strings/utf_string_conversions.h"
#include "base/timer/elapsed_timer.h"
#include "base/values.h"
#include "third_party/icu/source/common/unicode/locid.h"
#include "third_party/icu/source/i18n/unicode/timezone.h"
#include "vela/selection/recognizer.h"

int main(int argc, char** argv) {
  base::AtExitManager at_exit;
  base::CommandLine::Init(argc, argv);
  const base::CommandLine::StringVector args =
      base::CommandLine::ForCurrentProcess()->GetArgs();
  if (args.empty() || !base::i18n::InitializeICU()) {
    return 1;
  }
  UErrorCode status = U_ZERO_ERROR;
  icu::Locale::setDefault(
      icu::Locale(args.size() > 1 ? base::WideToASCII(args[1]).c_str() : "ru"),
      status);
  icu::TimeZone::adoptDefault(icu::TimeZone::createTimeZone("Europe/Belgrade"));
  std::string json;
  if (!base::ReadFileToString(base::FilePath(args[0]), &json)) {
    return 1;
  }
  const std::optional<base::ListValue> cases =
      base::JSONReader::ReadList(json, base::JSON_PARSE_RFC);
  if (!cases) {
    return 1;
  }
  for (const base::Value& each : *cases) {
    const base::DictValue& one = each.GetDict();
    vela::selection::Context context;
    const auto get = [&](const char* key, const char* other) {
      const std::string* value = one.FindString(key);
      return value ? *value : std::string(other);
    };
    context.page_language = get("page", "");
    context.host = get("host", "example.com");
    context.region = get("region", "RS");
    context.metric = one.FindBool("metric").value_or(true);
    CHECK(base::Time::FromUTCString("2026-12-29 12:00:00", &context.now));
    const std::u16string text = base::UTF8ToUTF16(get("text", ""));
    const base::ElapsedTimer timer;
    const std::optional<vela::selection::Found> found =
        vela::selection::Recognize(text, context);
    base::DictValue out;
    out.Set("us", static_cast<int>(timer.Elapsed().InMicroseconds()));
    if (found) {
      constexpr const char* kKinds[] = {"money", "unit",    "math",
                                        "time",  "phone",   "email",
                                        "geo",   "address", "translit"};
      out.Set("kind", kKinds[static_cast<int>(found->kind)]);
      out.Set("plain", found->plain);
      out.Set("text", found->kind == vela::selection::Kind::kMoney
                          ? vela::selection::ShowMoney(found->amounts[0],
                                                       found->currency)
                          : found->text);
      out.Set("whole", found->whole);
    }
    std::cout << base::WriteJson(out).value_or("{}") << "\n";
  }
  return 0;
}
