// Part of Vela.

#ifndef VELA_MEDIA_MEDIA_TOOL_UPDATER_H_
#define VELA_MEDIA_MEDIA_TOOL_UPDATER_H_

#include <memory>
#include <string>
#include <string_view>
#include <vector>

#include "base/containers/span.h"
#include "base/files/file_path.h"
#include "base/functional/callback.h"
#include "base/memory/scoped_refptr.h"
#include "base/memory/weak_ptr.h"
#include "base/time/time.h"

namespace network {
class SharedURLLoaderFactory;
class SimpleURLLoader;
}  // namespace network

namespace vela {

class MediaToolProcess;

// Whether `signature` (OpenPGP, version 4, RSA with SHA-512) was made for
// `text` by the key that signs the releases of yt-dlp.
bool IsSignedByYtDlp(std::string_view text, base::span<const uint8_t> signature);

// Keeps yt-dlp fresh: sites change and an old one stops working. Takes the
// official release, checks the signature and the hash, tries the program out
// and only then uses it. Until then, and after any failure, the previous one
// works.
class MediaToolUpdater {
 public:
  MediaToolUpdater(const base::FilePath& directory,
                   scoped_refptr<network::SharedURLLoaderFactory> loaders);
  MediaToolUpdater(const MediaToolUpdater&) = delete;
  MediaToolUpdater& operator=(const MediaToolUpdater&) = delete;
  ~MediaToolUpdater();

  // The newest working program: our copy, or the one that came with the
  // browser. Blocking.
  static base::FilePath Find(const base::FilePath& directory);

  // Looks for a release unless it did so within `age`. `done` gets true if a
  // newer program is ready.
  void Check(base::TimeDelta age, base::OnceCallback<void(bool)> done);

 private:
  using Body = base::OnceCallback<void(std::string)>;

  void Fetch(const std::string& url, size_t limit, Body done);
  void OnCurrent(std::string version);
  void OnRelease(std::string json);
  void OnSums(std::string sums);
  void OnSignature(std::string signature);
  void OnProgram(std::string program);
  void OnStored(base::FilePath trial);
  void OnTried(base::FilePath trial, int exit_code);
  void Finish(bool updated);

  const base::FilePath directory_;
  const scoped_refptr<network::SharedURLLoaderFactory> loaders_;
  std::unique_ptr<network::SimpleURLLoader> loader_;
  std::unique_ptr<MediaToolProcess> trial_;
  std::vector<base::OnceCallback<void(bool)>> waiting_;
  base::Time checked_;
  std::string current_;
  std::string wanted_;
  std::string sums_;
  std::string hash_;
  std::string answer_;
  base::WeakPtrFactory<MediaToolUpdater> weak_factory_{this};
};

}  // namespace vela

#endif  // VELA_MEDIA_MEDIA_TOOL_UPDATER_H_
