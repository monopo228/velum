// Part of Vela.

#ifndef VELA_UPDATES_UPDATE_SERVICE_H_
#define VELA_UPDATES_UPDATE_SERVICE_H_

#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "base/files/file_path.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/scoped_refptr.h"
#include "base/memory/weak_ptr.h"
#include "base/no_destructor.h"
#include "base/timer/timer.h"
#include "base/values.h"
#include "base/version.h"
#include "url/gurl.h"

class PrefRegistrySimple;
class PrefService;

namespace network {
class SharedURLLoaderFactory;
class SimpleURLLoader;
}  // namespace network

namespace vela {

// What velum.json says about the newest release.
struct ReleaseInfo {
  ReleaseInfo();
  ReleaseInfo(const ReleaseInfo&);
  ReleaseInfo& operator=(const ReleaseInfo&);
  ~ReleaseInfo();

  std::string name;     // "0.8.1"
  base::Version build;  // "159.0.8154.11302"
  GURL url;
  int64_t size = 0;
  std::string sha256;
  std::string notes;
};

// Reads {"manifest": "<json>", "signature": "<base64>"}. Nothing in it is
// looked at before the signature by one of `keys` is found to be good. The
// package must be at an address that begins with `prefix`.
std::optional<ReleaseInfo> ReadRelease(std::string_view text,
                                       const std::vector<std::string>& keys,
                                       std::string_view prefix);

// Keeps the browser fresh: looks at the releases on GitHub, downloads a newer
// one, checks it and lets Chromium's installer put it next to the running one.
// The new version starts working after a restart of the browser.
class UpdateService {
 public:
  static UpdateService& Get();
  static void RegisterPrefs(PrefRegistrySimple* registry);

  UpdateService(const UpdateService&) = delete;
  UpdateService& operator=(const UpdateService&) = delete;

  // `directory` is ours alone: everything in it is deleted.
  void Start(PrefService* prefs,
             scoped_refptr<network::SharedURLLoaderFactory> loaders,
             const base::FilePath& directory);

  // By the user: also installs what was left alone before.
  void Check(bool by_user);
  void SetAutomatic(bool automatic);
  base::DictValue GetState() const;

 private:
  friend class base::NoDestructor<UpdateService>;

  enum class Stage {
    kIdle,
    kChecking,
    kAvailable,
    kDownloading,
    kInstalling,
    kReady,
    kFailed,
  };

  UpdateService();
  ~UpdateService();

  void OnTimer();
  void OnManifest(bool by_user, std::optional<std::string> text);
  void OnInstallableKnown(bool installable);
  void Offer(bool by_user);
  void Download();
  void OnDownloaded(base::FilePath file);
  void OnInstalled(int exit_code);
  void Fail(const std::string& reason);

  raw_ptr<PrefService> prefs_ = nullptr;
  scoped_refptr<network::SharedURLLoaderFactory> loaders_;
  base::FilePath directory_;
  GURL feed_;
  std::string prefix_;
  std::vector<std::string> keys_;
  // Not known for a moment after the start.
  std::optional<bool> installable_;
  bool by_user_ = false;

  Stage stage_ = Stage::kIdle;
  std::string reason_;
  std::optional<ReleaseInfo> release_;
  int64_t received_ = 0;
  std::unique_ptr<network::SimpleURLLoader> loader_;
  base::RepeatingTimer timer_;
  base::WeakPtrFactory<UpdateService> weak_factory_{this};
};

}  // namespace vela

#endif  // VELA_UPDATES_UPDATE_SERVICE_H_
