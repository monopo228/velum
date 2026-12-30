// Part of Vela.

#ifndef VELA_SELECTION_RATES_H_
#define VELA_SELECTION_RATES_H_

#include <map>
#include <memory>
#include <optional>
#include <string>
#include <string_view>

#include "base/callback_list.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/scoped_refptr.h"
#include "base/no_destructor.h"
#include "base/time/time.h"

class PrefRegistrySimple;
class PrefService;

namespace network {
class SharedURLLoaderFactory;
class SimpleURLLoader;
}  // namespace network

namespace vela::selection {

struct Rate {
  double value = 0;  // How much one euro costs.
  std::string date;  // "2026-12-29"
};
using Rates = std::map<std::string, Rate>;

// Reads the answer of either source; empty if it is not one.
Rates ReadRates(std::string_view json);

// Rates of currencies. They are asked for as a whole, the same file for
// everybody, and only when somebody selects an amount of money: which one,
// is never sent. Kept until the next day and as long as there is no network.
class RateService {
 public:
  static RateService& Get();
  static void RegisterPrefs(PrefRegistrySimple* registry);

  RateService(const RateService&) = delete;
  RateService& operator=(const RateService&) = delete;

  // Only remembers what is needed, nothing is read or loaded yet.
  void Start(PrefService* prefs,
             scoped_refptr<network::SharedURLLoaderFactory> loaders);

  // Looks for fresh rates if the ones here are old. `changed` runs when they
  // came or when it is known that they will not.
  base::CallbackListSubscription Refresh(base::RepeatingClosure changed);

  bool is_loading() const { return loader_ != nullptr; }

  // Empty if one of the currencies is not known.
  std::optional<double> Convert(double amount,
                                const std::string& from,
                                const std::string& to) const;
  // Of the older one of the two rates.
  std::string DateOf(const std::string& from, const std::string& to) const;

 private:
  friend class base::NoDestructor<RateService>;

  RateService();
  ~RateService();

  void Load(size_t source);
  void OnLoaded(size_t source, std::optional<std::string> body);

  Rates rates_;
  base::Time checked_;
  base::Time tried_;
  raw_ptr<PrefService> prefs_ = nullptr;
  scoped_refptr<network::SharedURLLoaderFactory> loaders_;
  std::unique_ptr<network::SimpleURLLoader> loader_;
  base::RepeatingClosureList changed_;
};

}  // namespace vela::selection

#endif  // VELA_SELECTION_RATES_H_
