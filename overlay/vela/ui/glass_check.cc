// Part of Vela.

#include "vela/ui/glass_check.h"

#include <windows.h>

#include <pdh.h>
#include <pdhmsg.h>
#include <tlhelp32.h>

#include <algorithm>
#include <memory>
#include <optional>
#include <set>
#include <string>
#include <utility>
#include <vector>

#include "base/command_line.h"
#include "base/functional/bind.h"
#include "base/functional/callback.h"
#include "base/memory/raw_ptr.h"
#include "base/no_destructor.h"
#include "base/strings/strcat.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_util.h"
#include "base/task/thread_pool.h"
#include "base/threading/sequence_bound.h"
#include "base/time/time.h"
#include "base/win/scoped_handle.h"
#include "components/prefs/pref_registry_simple.h"
#include "components/prefs/pref_service.h"
#include "components/version_info/version_info.h"
#include "vela/ui/glass.h"

namespace vela {

namespace {

// Version 0.11.0 had only on and off.
constexpr char kOldPref[] = "vela.glass";
// Good answers in a row, or bad ones if it is below zero.
constexpr char kStreakPref[] = "vela.glass_streak";
// The build for which the answer is known.
constexpr char kCheckedPref[] = "vela.glass_checked";
constexpr char kOfferedPref[] = "vela.glass_offered";

constexpr int kEnough = 3;
// Percent of the video card. A strong one needs a few; from here on the
// desktop has little left for anything else, and windows begin to jerk.
constexpr double kTooMuch = 50;
constexpr base::TimeDelta kShortest = base::Milliseconds(700);
// If the counters of this computer do not work, they are not asked for ever.
constexpr int kMostAttempts = 10;

double Limit() {
#if !defined(OFFICIAL_BUILD)
  // For tests/native/glass.test.mjs.
  int percent;
  if (base::StringToInt(
          base::CommandLine::ForCurrentProcess()->GetSwitchValueASCII(
              "velum-glass-limit"),
          &percent)) {
    return percent;
  }
#endif
  return kTooMuch;
}

// Processes that draw the desktop, as their counters begin: "pid_123_".
std::set<std::wstring> FindDesktopProcesses() {
  std::set<std::wstring> found;
  base::win::ScopedHandle snapshot(
      ::CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0));
  PROCESSENTRY32W entry = {.dwSize = sizeof(entry)};
  if (snapshot.is_valid() && ::Process32FirstW(snapshot.get(), &entry)) {
    do {
      if (base::EqualsCaseInsensitiveASCII(std::wstring_view(entry.szExeFile),
                                           L"dwm.exe")) {
        found.insert(base::StrCat(
            {L"pid_", base::NumberToWString(entry.th32ProcessID), L"_"}));
      }
    } while (::Process32NextW(snapshot.get(), &entry));
  }
  return found;
}

// Counts from its creation to Finish(). Lives where blocking is allowed.
class DesktopLoad {
 public:
  DesktopLoad() {
    if (::PdhOpenQueryW(nullptr, 0, &query_) != ERROR_SUCCESS) {
      query_ = nullptr;
      return;
    }
    for (const std::wstring& process : FindDesktopProcesses()) {
      PDH_HCOUNTER counter;
      if (::PdhAddEnglishCounterW(
              query_,
              base::StrCat({L"\\GPU Engine(", process,
                            L"*)\\Utilization Percentage"})
                  .c_str(),
              0, &counter) == ERROR_SUCCESS) {
        counters_.push_back(counter);
      }
    }
    ::PdhCollectQueryData(query_);
    begin_ = base::TimeTicks::Now();
  }
  DesktopLoad(const DesktopLoad&) = delete;
  DesktopLoad& operator=(const DesktopLoad&) = delete;
  ~DesktopLoad() {
    if (query_) {
      ::PdhCloseQuery(query_);
    }
  }

  // The busiest part of the video card, in percent.
  std::optional<double> Finish() {
    if (counters_.empty() || base::TimeTicks::Now() - begin_ < kShortest ||
        ::PdhCollectQueryData(query_) != ERROR_SUCCESS) {
      return std::nullopt;
    }
    std::optional<double> most;
    for (const PDH_HCOUNTER counter : counters_) {
      DWORD size = 0;
      DWORD count = 0;
      if (::PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &size, &count,
                                         nullptr) != static_cast<PDH_STATUS>(PDH_MORE_DATA)) {
        continue;
      }
      // Names lie behind the items, in the same buffer.
      std::vector<PDH_FMT_COUNTERVALUE_ITEM_W> items(
          size / sizeof(PDH_FMT_COUNTERVALUE_ITEM_W) + 1);
      if (::PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &size, &count,
                                         items.data()) != ERROR_SUCCESS) {
        continue;
      }
      for (DWORD i = 0; i < count; ++i) {
        if (items[i].FmtValue.CStatus == PDH_CSTATUS_VALID_DATA ||
            items[i].FmtValue.CStatus == PDH_CSTATUS_NEW_DATA) {
          most = std::max(most.value_or(0), items[i].FmtValue.doubleValue);
        }
      }
    }
    return most;
  }

 private:
  PDH_HQUERY query_ = nullptr;
  std::vector<PDH_HCOUNTER> counters_;
  base::TimeTicks begin_;
};

class GlassCheck {
 public:
  void Start(PrefService* prefs, base::RepeatingClosure offer) {
    if (!IsGlassOn() || prefs->GetBoolean(kOfferedPref) ||
        prefs->GetString(kCheckedPref) == version_info::GetVersionNumber()) {
      return;
    }
    prefs_ = prefs;
    offer_ = std::move(offer);
    SetWindowMoveCallback(
        base::BindRepeating(&GlassCheck::OnMove, base::Unretained(this)));
  }

 private:
  void OnMove(bool moving) {
    if (moving) {
      load_ = base::SequenceBound<DesktopLoad>(
          base::ThreadPool::CreateSequencedTaskRunner(
              {base::MayBlock(), base::TaskPriority::USER_VISIBLE,
               base::TaskShutdownBehavior::CONTINUE_ON_SHUTDOWN}));
    } else if (load_) {
      load_.AsyncCall(&DesktopLoad::Finish)
          .Then(base::BindOnce(&GlassCheck::OnMeasured,
                               base::Unretained(this)));
      load_.Reset();
    }
  }

  void OnMeasured(std::optional<double> load) {
    if (!offer_) {
      return;
    }
    if (!load) {
      if (++failed_ == kMostAttempts) {
        Stop();
      }
      return;
    }
    const int before = prefs_->GetInteger(kStreakPref);
    const int streak = *load < Limit() ? std::max(before, 0) + 1
                                       : std::min(before, 0) - 1;
    prefs_->SetInteger(kStreakPref, streak);
    if (streak >= kEnough) {
      prefs_->SetString(kCheckedPref,
                        std::string(version_info::GetVersionNumber()));
      prefs_->ClearPref(kStreakPref);
      Stop();
    } else if (streak <= -kEnough) {
      prefs_->SetBoolean(kOfferedPref, true);
      prefs_->ClearPref(kStreakPref);
      offer_.Run();
      Stop();
    }
  }

  void Stop() {
    offer_.Reset();
    SetWindowMoveCallback(base::RepeatingCallback<void(bool)>());
  }

  raw_ptr<PrefService> prefs_ = nullptr;
  base::RepeatingClosure offer_;
  base::SequenceBound<DesktopLoad> load_;
  int failed_ = 0;
};

}  // namespace

void RegisterGlassPrefs(PrefRegistrySimple* registry) {
  registry->RegisterIntegerPref(kGlassLevelPref,
                                static_cast<int>(GlassLevel::kUsual));
  registry->RegisterBooleanPref(kOldPref, true);
  registry->RegisterIntegerPref(kStreakPref, 0);
  registry->RegisterStringPref(kCheckedPref, std::string());
  registry->RegisterBooleanPref(kOfferedPref, false);
}

GlassLevel ReadGlassLevel(PrefService* prefs) {
  if (prefs->HasPrefPath(kOldPref)) {
    if (!prefs->GetBoolean(kOldPref)) {
      prefs->SetInteger(kGlassLevelPref, static_cast<int>(GlassLevel::kOff));
    }
    prefs->ClearPref(kOldPref);
  }
  return static_cast<GlassLevel>(
      std::clamp(prefs->GetInteger(kGlassLevelPref), 0, 2));
}

void StartGlassCheck(PrefService* prefs, base::RepeatingClosure offer) {
  static base::NoDestructor<GlassCheck> check;
  check->Start(prefs, std::move(offer));
}

}  // namespace vela
