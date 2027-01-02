// Part of Vela.

#include "vela/updates/update_service.h"

#include <algorithm>
#include <array>
#include <utility>

#include "base/base64.h"
#include "base/base_paths.h"
#include "base/command_line.h"
#include "base/files/file.h"
#include "base/files/file_util.h"
#include "base/functional/bind.h"
#include "base/functional/callback_helpers.h"
#include "base/json/json_reader.h"
#include "base/logging.h"
#include "base/path_service.h"
#include "base/process/launch.h"
#include "base/process/process.h"
#include "base/strings/strcat.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_split.h"
#include "base/strings/string_util.h"
#include "base/task/thread_pool.h"
#include "base/threading/scoped_blocking_call.h"
#include "base/time/time.h"
#include "build/build_config.h"
#include "components/prefs/pref_registry_simple.h"
#include "components/prefs/pref_service.h"
#include "components/version_info/version_info.h"
#include "crypto/hash.h"
#include "crypto/keypair.h"
#include "crypto/sign.h"
#include "net/base/load_flags.h"
#include "net/base/network_change_notifier.h"
#include "net/base/request_priority.h"
#include "net/traffic_annotation/network_traffic_annotation.h"
#include "services/network/public/cpp/resource_request.h"
#include "services/network/public/cpp/shared_url_loader_factory.h"
#include "services/network/public/cpp/simple_url_loader.h"
#include "vela/updates/release.h"

namespace vela {

namespace {

constexpr char kCheckedPref[] = "vela.updates.checked";
// The build whose installation did not work. It is not downloaded again and
// again: only when the user asks.
constexpr char kBrokenPref[] = "vela.updates.broken";

// Signed together with the manifest, so that a signature made for something
// else can never be taken for one of an update.
constexpr char kContext[] = "velum-update-v1\n";

constexpr base::TimeDelta kFirstLook = base::Minutes(1);
constexpr base::TimeDelta kLookEvery = base::Hours(1);
constexpr base::TimeDelta kCheckEvery = base::Hours(6);
constexpr int64_t kLargest = int64_t{1} << 30;

#if !defined(OFFICIAL_BUILD)
// For tests/updates only; the browser that people use does not have them. The
// first is a list of homes with commas.
constexpr char kTestFeed[] = "velum-update-feed";
constexpr char kTestKey[] = "velum-update-key";
#endif

constexpr net::NetworkTrafficAnnotationTag kTraffic =
    net::DefineNetworkTrafficAnnotation("vela_browser_update", R"(
        semantics {
          sender: "Vela updates"
          description: "Looks for a new release of the browser on GitHub and "
            "downloads it."
          trigger: "Every few hours, or the button in the settings."
          data: "None."
          destination: OTHER
        }
        policy {
          cookies_allowed: NO
          setting: "Settings of Velum, Updates."
          policy_exception_justification: "Personal browser."
        })");

std::unique_ptr<network::SimpleURLLoader> Load(const GURL& url) {
  auto request = std::make_unique<network::ResourceRequest>();
  request->url = url;
  request->credentials_mode = network::mojom::CredentialsMode::kOmit;
  request->load_flags = net::LOAD_BYPASS_CACHE | net::LOAD_DISABLE_CACHE;
  // Else the file is written by a task that a busy computer puts off.
  request->priority = net::LOW;
  auto loader = network::SimpleURLLoader::Create(std::move(request), kTraffic);
  loader->SetRetryOptions(2, network::SimpleURLLoader::RETRY_ON_5XX |
                                 network::SimpleURLLoader::RETRY_ON_NETWORK_CHANGE);
  return loader;
}

// Whether this is a copy made by the installer: only that one can be replaced.
bool IsInstalled() {
  base::FilePath program;
  base::FilePath local;
  return base::PathService::Get(base::DIR_EXE, &program) &&
         base::PathService::Get(base::DIR_LOCAL_APP_DATA, &local) &&
         local.IsParent(program) &&
         base::PathExists(program.AppendASCII(version_info::GetVersionNumber())
                              .Append(FILE_PATH_LITERAL("Installer"))
                              .Append(FILE_PATH_LITERAL("setup.exe")));
}

// Checks the package and runs it. Returns the exit code, -1 if the file is not
// the promised one. Blocking.
int Install(const base::FilePath& file, const ReleaseInfo& release) {
  base::ScopedBlockingCall blocking(FROM_HERE, base::BlockingType::WILL_BLOCK);
  {
    base::File package(file, base::File::FLAG_OPEN | base::File::FLAG_READ);
    std::array<uint8_t, crypto::hash::kSha256Size> digest;
    if (!package.IsValid() || package.GetLength() != release.size ||
        !crypto::hash::HashFile(crypto::hash::kSha256, &package, digest) ||
        base::ToLowerASCII(base::HexEncode(digest)) != release.sha256) {
      LOG(ERROR) << "The update is damaged";
      return -1;
    }
  }
  base::CommandLine command(file);
  command.AppendSwitch("do-not-launch-chrome");
  base::LaunchOptions options;
  options.start_hidden = true;
  options.current_directory = file.DirName();
  const base::Process process = base::LaunchProcess(command, options);
  int exit_code = -2;
  if (process.IsValid()) {
    process.WaitForExit(&exit_code);
  }
  base::DeletePathRecursively(file.DirName());
  return exit_code;
}

}  // namespace

ReleaseInfo::ReleaseInfo() = default;
ReleaseInfo::ReleaseInfo(const ReleaseInfo&) = default;
ReleaseInfo& ReleaseInfo::operator=(const ReleaseInfo&) = default;
ReleaseInfo::~ReleaseInfo() = default;

std::optional<ReleaseInfo> ReadRelease(std::string_view text,
                                       const std::vector<std::string>& keys,
                                       const std::vector<std::string>& homes) {
  const std::optional<base::DictValue> envelope =
      base::JSONReader::ReadDict(text, base::JSON_PARSE_RFC);
  const std::string* manifest =
      envelope ? envelope->FindString("manifest") : nullptr;
  const std::string* signature =
      envelope ? envelope->FindString("signature") : nullptr;
  if (!manifest || !signature) {
    return std::nullopt;
  }
  const std::optional<std::vector<uint8_t>> bytes =
      base::Base64Decode(*signature);
  const std::string message = base::StrCat({kContext, *manifest});
  const bool good =
      bytes && std::ranges::any_of(keys, [&](const std::string& text) {
        const std::optional<std::vector<uint8_t>> key = base::Base64Decode(text);
        return key && key->size() == 32 &&
               crypto::sign::Verify(
                   crypto::sign::ED25519,
                   crypto::keypair::PublicKey::FromEd25519PublicKey(
                       base::span(*key).first<32>()),
                   base::as_byte_span(message), *bytes);
      });
  if (!good) {
    LOG(ERROR) << "The signature of the update is not valid";
    return std::nullopt;
  }

  const std::optional<base::DictValue> facts =
      base::JSONReader::ReadDict(*manifest, base::JSON_PARSE_RFC);
  if (!facts || facts->FindInt("format") != 1) {
    return std::nullopt;
  }
  const auto string = [&](std::string_view key) {
    const std::string* value = facts->FindString(key);
    return value ? *value : std::string();
  };
  ReleaseInfo release;
  release.name = string("version");
  release.build = base::Version(string("build"));
  const GURL address(string("url"));
  const std::string url = address.is_valid() ? address.spec() : std::string();
  for (const std::string& home : homes) {
    const std::string prefix = base::StrCat({home, "download/"});
    if (url.starts_with(prefix)) {
      release.file = url.substr(prefix.size());
      break;
    }
  }
  release.size = static_cast<int64_t>(facts->FindDouble("size").value_or(0));
  release.sha256 = base::ToLowerASCII(string("sha256"));
  release.notes = string("notes");
  if (release.name.empty() || !release.build.IsValid() ||
      release.file.empty() || release.size <= 0 || release.size > kLargest ||
      release.sha256.size() != 64) {
    return std::nullopt;
  }
  return release;
}

// static
UpdateService& UpdateService::Get() {
  static base::NoDestructor<UpdateService> service;
  return *service;
}

// static
void UpdateService::RegisterPrefs(PrefRegistrySimple* registry) {
  registry->RegisterBooleanPref(kAutomaticUpdatesPref, true);
  registry->RegisterTimePref(kCheckedPref, base::Time());
  registry->RegisterStringPref(kBrokenPref, std::string());
}

UpdateService::UpdateService() = default;
UpdateService::~UpdateService() = default;

void UpdateService::Start(
    PrefService* prefs,
    scoped_refptr<network::SharedURLLoaderFactory> loaders,
    const base::FilePath& directory) {
  prefs_ = prefs;
  loaders_ = std::move(loaders);
  directory_ = directory;
  for (const char* address : kReleaseAddresses) {
    homes_.push_back(
        base::StrCat({"https://github.com/", address, "/releases/"}));
  }
  for (const char* key : kReleaseKeys) {
    keys_.emplace_back(key);
  }
  bool test = false;
#if !defined(OFFICIAL_BUILD)
  const base::CommandLine& line = *base::CommandLine::ForCurrentProcess();
  if (line.HasSwitch(kTestFeed)) {
    test = true;
    homes_ = base::SplitString(line.GetSwitchValueASCII(kTestFeed), ",",
                               base::TRIM_WHITESPACE, base::SPLIT_WANT_NONEMPTY);
    keys_ = {line.GetSwitchValueASCII(kTestKey)};
  }
#endif
  // Also removes what was left by a browser that was closed in the middle of an
  // update. Not of the lowest priority: on a busy computer such a task waits for
  // minutes, and a new release would only be offered as a link.
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock(), base::TaskPriority::USER_VISIBLE},
      base::BindOnce(
          [](const base::FilePath& directory, bool test) {
            base::DeletePathRecursively(directory);
            return test || IsInstalled();
          },
          directory_, test),
      base::BindOnce(&UpdateService::OnInstallableKnown,
                     weak_factory_.GetWeakPtr()));
  if (!homes_.empty() && !test) {
    timer_.Start(FROM_HERE, kFirstLook,
                 base::BindRepeating(&UpdateService::OnTimer,
                                     base::Unretained(this)));
  }
}

void UpdateService::OnTimer() {
  // A computer that slept or was offline is not made to wait for hours.
  if (timer_.GetCurrentDelay() != kLookEvery) {
    timer_.Start(FROM_HERE, kLookEvery,
                 base::BindRepeating(&UpdateService::OnTimer,
                                     base::Unretained(this)));
  }
  const base::TimeDelta passed =
      base::Time::Now() - prefs_->GetTime(kCheckedPref);
  if (prefs_->GetBoolean(kAutomaticUpdatesPref) &&
      (passed.is_negative() || passed >= kCheckEvery)) {
    Check(/*by_user=*/false);
  }
}

void UpdateService::SetAutomatic(bool automatic) {
  prefs_->SetBoolean(kAutomaticUpdatesPref, automatic);
}

void UpdateService::Check(bool by_user) {
  if (homes_.empty() || stage_ == Stage::kChecking ||
      stage_ == Stage::kDownloading || stage_ == Stage::kInstalling ||
      stage_ == Stage::kReady) {
    return;
  }
  stage_ = Stage::kChecking;
  release_.reset();
  home_ = 0;
  forged_ = false;
  Ask(by_user);
}

void UpdateService::Ask(bool by_user) {
  loader_ =
      Load(GURL(base::StrCat({homes_[home_], "latest/download/velum.json"})));
  loader_->SetTimeoutDuration(base::Seconds(30));
  loader_->DownloadToString(
      loaders_.get(),
      base::BindOnce(&UpdateService::OnManifest, weak_factory_.GetWeakPtr(),
                     by_user),
      64 * 1024);
}

void UpdateService::OnManifest(bool by_user, std::optional<std::string> text) {
  loader_.reset();
  std::optional<ReleaseInfo> release =
      text ? ReadRelease(*text, keys_, homes_) : std::nullopt;
  if (!release) {
    forged_ |= text.has_value();
    if (++home_ < homes_.size()) {
      Ask(by_user);
      return;
    }
    Fail(forged_ ? "signature" : "network");
    return;
  }
  prefs_->SetTime(kCheckedPref, base::Time::Now());
  // Never an older one, even with a good signature.
  if (release->build <= version_info::GetVersion()) {
    release_.reset();
    stage_ = Stage::kIdle;
    return;
  }
  release_ = std::move(release);
  if (!installable_) {
    // OnInstallableKnown() goes on.
    by_user_ = by_user;
    return;
  }
  Offer(by_user);
}

void UpdateService::OnInstallableKnown(bool installable) {
  installable_ = installable;
  if (stage_ == Stage::kChecking && release_) {
    Offer(by_user_);
  }
}

void UpdateService::Offer(bool by_user) {
  const bool wait =
      prefs_->GetString(kBrokenPref) == release_->build.GetString() ||
      net::NetworkChangeNotifier::GetConnectionCost() ==
          net::NetworkChangeNotifier::CONNECTION_COST_METERED;
  if (!*installable_ || (wait && !by_user)) {
    stage_ = Stage::kAvailable;
    return;
  }
  Download();
}

void UpdateService::Download() {
  stage_ = Stage::kDownloading;
  received_ = 0;
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock()},
      base::BindOnce(
          [](const base::FilePath& directory) {
            return base::DeletePathRecursively(directory) &&
                   base::CreateDirectory(directory);
          },
          directory_),
      base::BindOnce(
          [](base::WeakPtr<UpdateService> self, bool ready) {
            if (!self) {
              return;
            }
            if (!ready) {
              self->Fail("disk");
              return;
            }
            self->loader_ = Load(GURL(
                base::StrCat({self->homes_[self->home_], "download/",
                              self->release_->file})));
            self->loader_->SetOnDownloadProgressCallback(base::BindRepeating(
                [](UpdateService* self, uint64_t received) {
                  self->received_ = static_cast<int64_t>(received);
                },
                base::Unretained(self.get())));
            self->loader_->DownloadToFile(
                self->loaders_.get(),
                base::BindOnce(&UpdateService::OnDownloaded, self),
                self->directory_.Append(FILE_PATH_LITERAL("VelumUpdate.exe")),
                self->release_->size);
          },
          weak_factory_.GetWeakPtr()));
}

void UpdateService::OnDownloaded(base::FilePath file) {
  loader_.reset();
  if (file.empty()) {
    Fail("network");
    return;
  }
  stage_ = Stage::kInstalling;
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE,
      {base::MayBlock(), base::WithBaseSyncPrimitives(),
       base::TaskShutdownBehavior::CONTINUE_ON_SHUTDOWN},
      base::BindOnce(&Install, file, *release_),
      base::BindOnce(&UpdateService::OnInstalled, weak_factory_.GetWeakPtr()));
}

void UpdateService::OnInstalled(int exit_code) {
  if (exit_code != 0) {
    LOG(ERROR) << "Update " << release_->name << " failed: " << exit_code;
    prefs_->SetString(kBrokenPref, release_->build.GetString());
    Fail(exit_code == -1 ? "damaged" : "install");
    return;
  }
  prefs_->ClearPref(kBrokenPref);
  stage_ = Stage::kReady;
}

void UpdateService::Fail(const std::string& reason) {
  reason_ = reason;
  stage_ = Stage::kFailed;
}

base::DictValue UpdateService::GetState() const {
  static constexpr auto kNames = std::to_array<const char*>(
      {"idle", "checking", "available", "downloading", "installing", "ready",
       "failed"});
  base::DictValue state;
  state.Set("version", kReleaseVersion);
  state.Set("chromium", version_info::GetVersionNumber());
  state.Set("stage",
            !homes_.empty() ? kNames[static_cast<size_t>(stage_)] : "off");
  state.Set("installable", installable_.value_or(false));
  state.Set("automatic", prefs_ && prefs_->GetBoolean(kAutomaticUpdatesPref));
  state.Set("checked", prefs_ ? prefs_->GetTime(kCheckedPref)
                                    .InMillisecondsFSinceUnixEpochIgnoringNull()
                              : 0.0);
  state.Set("reason", stage_ == Stage::kFailed ? reason_ : std::string());
  if (release_ && stage_ != Stage::kIdle) {
    state.Set("newVersion", release_->name);
    state.Set("notes", release_->notes);
    state.Set("progress", static_cast<double>(received_) / release_->size);
    // Only a page where a release signed by us was found. Without one the
    // address may belong to somebody else, and no one should be sent there.
    state.Set("page", base::StrCat({homes_[home_], "latest"}));
  }
  return state;
}

}  // namespace vela
