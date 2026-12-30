// Part of Vela.

#include "vela/selection/rates.h"

#include <algorithm>
#include <cmath>
#include <iterator>
#include <utility>

#include "base/command_line.h"
#include "base/functional/bind.h"
#include "base/json/json_reader.h"
#include "base/json/values_util.h"
#include "base/strings/string_util.h"
#include "base/values.h"
#include "components/prefs/pref_registry_simple.h"
#include "components/prefs/pref_service.h"
#include "net/base/load_flags.h"
#include "net/traffic_annotation/network_traffic_annotation.h"
#include "services/network/public/cpp/resource_request.h"
#include "services/network/public/cpp/shared_url_loader_factory.h"
#include "services/network/public/cpp/simple_url_loader.h"
#include "url/gurl.h"
#include "vela/selection/recognizer.h"

namespace vela::selection {
namespace {

constexpr char kRatesPref[] = "vela.currency_rates";

// Rates of central banks, joined by Frankfurter (open source, no keys). The
// second one is a file in the public domain, for the days when the first does
// not answer.
constexpr const char* kSources[] = {
    "https://api.frankfurter.dev/v2/rates?base=EUR",
    "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/"
    "currencies/eur.min.json",
};
constexpr base::TimeDelta kFresh = base::Hours(12);
constexpr base::TimeDelta kTryAgain = base::Seconds(20);
constexpr base::TimeDelta kTimeout = base::Seconds(8);
constexpr size_t kLargest = 512 * 1024;

#if !defined(OFFICIAL_BUILD)
// For tests/selection only.
constexpr char kTestSource[] = "velum-rates";
#endif

constexpr net::NetworkTrafficAnnotationTag kTraffic =
    net::DefineNetworkTrafficAnnotation("vela_currency_rates", R"(
        semantics {
          sender: "Vela currency rates"
          description: "Downloads the rates of all currencies, to show an "
            "amount of money in the currency of the user."
          trigger: "The user opens the context menu of a selected amount of "
            "money, not more than twice a day."
          data: "None. The amount and the currency are not sent."
          destination: OTHER
        }
        policy {
          cookies_allowed: NO
          setting: "Settings, Pages and documents, Selected text."
          policy_exception_justification: "Personal browser."
        })");

bool IsDate(std::string_view text) {
  return text.size() == 10 && text[4] == '-' && text[7] == '-';
}

void Add(Rates& rates,
         std::string_view currency,
         std::optional<double> value,
         const std::string& date) {
  const std::string code = base::ToUpperASCII(currency);
  if (value && std::isfinite(*value) && *value > 0 &&
      std::ranges::contains(KnownCurrencies(), code)) {
    rates[code] = {*value, date};
  }
}

}  // namespace

Rates ReadRates(std::string_view json) {
  Rates rates;
  const std::optional<base::Value> root =
      base::JSONReader::Read(json, base::JSON_PARSE_RFC);
  if (!root) {
    return rates;
  }
  if (root->is_list()) {
    // [{"date": "2026-12-29", "base": "EUR", "quote": "RSD", "rate": 117.3}]
    for (const base::Value& each : root->GetList()) {
      const base::DictValue* one = each.GetIfDict();
      const std::string* base = one ? one->FindString("base") : nullptr;
      const std::string* quote = one ? one->FindString("quote") : nullptr;
      const std::string* date = one ? one->FindString("date") : nullptr;
      if (base && quote && date && *base == "EUR" && IsDate(*date)) {
        Add(rates, *quote, one->FindDouble("rate"), *date);
      }
    }
  } else if (root->is_dict()) {
    // {"date": "2026-12-29", "eur": {"rsd": 117.3}}
    const std::string* date = root->GetDict().FindString("date");
    const base::DictValue* all = root->GetDict().FindDict("eur");
    if (date && all && IsDate(*date)) {
      for (const auto [code, value] : *all) {
        Add(rates, code, value.GetIfDouble(), *date);
      }
    }
  }
  if (rates.size() < 20) {
    return Rates();  // Something else, or most of it is missing.
  }
  std::string newest;
  for (const auto& [code, rate] : rates) {
    newest = std::max(newest, rate.date);
  }
  rates["EUR"] = {1, newest};
  // They became the euro, but old prices are still on pages.
  rates.insert({"BGN", {1.95583, newest}});
  rates.insert({"HRK", {7.5345, newest}});
  return rates;
}

// static
RateService& RateService::Get() {
  static base::NoDestructor<RateService> service;
  return *service;
}

RateService::RateService() = default;
RateService::~RateService() = default;

// static
void RateService::RegisterPrefs(PrefRegistrySimple* registry) {
  registry->RegisterDictionaryPref(kRatesPref);
}

void RateService::Start(
    PrefService* prefs,
    scoped_refptr<network::SharedURLLoaderFactory> loaders) {
  prefs_ = prefs;
  loaders_ = std::move(loaders);
}

base::CallbackListSubscription RateService::Refresh(
    base::RepeatingClosure changed) {
  base::CallbackListSubscription subscription =
      changed_.Add(std::move(changed));
  const base::Time now = base::Time::Now();
  if (!prefs_) {
    return subscription;
  }
  if (rates_.empty()) {
    const base::DictValue& stored = prefs_->GetDict(kRatesPref);
    if (const base::DictValue* all = stored.FindDict("rates")) {
      for (const auto [code, value] : *all) {
        const base::DictValue* one = value.GetIfDict();
        const std::string* date = one ? one->FindString("date") : nullptr;
        if (date && IsDate(*date)) {
          Add(rates_, code, one->FindDouble("value"), *date);
        }
      }
      checked_ =
          base::ValueToTime(stored.Find("checked")).value_or(base::Time());
    }
  }
  // A clock that was set back must not keep old rates for ever.
  const bool fresh = checked_ <= now && now - checked_ < kFresh;
  const bool just_tried = tried_ <= now && now - tried_ < kTryAgain;
  if (!loader_ && !(fresh && !rates_.empty()) && !just_tried) {
    tried_ = now;
    Load(0);
  }
  return subscription;
}

void RateService::Load(size_t source) {
  auto request = std::make_unique<network::ResourceRequest>();
  request->url = GURL(kSources[source]);
#if !defined(OFFICIAL_BUILD)
  const base::CommandLine& command = *base::CommandLine::ForCurrentProcess();
  if (command.HasSwitch(kTestSource)) {
    request->url = GURL(command.GetSwitchValueASCII(kTestSource));
  }
#endif
  request->credentials_mode = network::mojom::CredentialsMode::kOmit;
  request->load_flags = net::LOAD_BYPASS_CACHE | net::LOAD_DISABLE_CACHE;
  loader_ = network::SimpleURLLoader::Create(std::move(request), kTraffic);
  loader_->SetTimeoutDuration(kTimeout);
  loader_->DownloadToString(
      loaders_.get(),
      base::BindOnce(&RateService::OnLoaded, base::Unretained(this), source),
      kLargest);
}

void RateService::OnLoaded(size_t source, std::optional<std::string> body) {
  loader_.reset();
  Rates rates = body ? ReadRates(*body) : Rates();
  if (rates.empty() && source + 1 < std::size(kSources)) {
    Load(source + 1);
    return;
  }
  if (!rates.empty()) {
    rates_ = std::move(rates);
    checked_ = base::Time::Now();
    base::DictValue all;
    for (const auto& [code, rate] : rates_) {
      all.Set(
          code,
          base::DictValue().Set("value", rate.value).Set("date", rate.date));
    }
    prefs_->SetDict(kRatesPref, base::DictValue()
                                    .Set("checked", base::TimeToValue(checked_))
                                    .Set("rates", std::move(all)));
  }
  changed_.Notify();
}

std::optional<double> RateService::Convert(double amount,
                                           const std::string& from,
                                           const std::string& to) const {
  const auto source = rates_.find(from);
  const auto target = rates_.find(to);
  if (source == rates_.end() || target == rates_.end()) {
    return std::nullopt;
  }
  return amount / source->second.value * target->second.value;
}

std::string RateService::DateOf(const std::string& from,
                                const std::string& to) const {
  const auto source = rates_.find(from);
  const auto target = rates_.find(to);
  return source == rates_.end() || target == rates_.end()
             ? std::string()
             : std::min(source->second.date, target->second.date);
}

}  // namespace vela::selection
