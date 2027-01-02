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
  // "v0.8.1/Velum-0.8.1-Update.exe": the package is taken from where the
  // manifest was found, whatever address it names.
  std::string file;
  int64_t size = 0;
  std::string sha256;
  std::string notes;
};

// Reads {"manifest": "<json>", "signature": "<base64>"}. Nothing in it is
// looked at before the signature by one of `keys` is found to be good. The
// package must be at one of `homes`, which look like
// "https://github.com/owner/name/releases/".
std::optional<ReleaseInfo> ReadRelease(std::string_view text,
                                       const std::vector<std::string>& keys,
                                       const std::vector<std::string>& homes);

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
  void Ask(bool by_user);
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
  std::vector<std::string> homes_;
  // The one that is asked now or has answered.
  size_t home_ = 0;
  bool forged_ = false;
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
