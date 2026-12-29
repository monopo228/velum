// Part of Vela.

#ifndef VELA_MEDIA_MEDIA_SERVICE_H_
#define VELA_MEDIA_MEDIA_SERVICE_H_

#include <map>
#include <memory>
#include <optional>
#include <string>
#include <vector>

#include "base/files/file_path.h"
#include "base/functional/callback.h"
#include "base/memory/raw_ref.h"
#include "base/memory/weak_ptr.h"
#include "base/supports_user_data.h"
#include "base/time/time.h"
#include "base/values.h"
#include "url/gurl.h"
#include "vela/media/media_tool_updater.h"

namespace content {
class BrowserContext;
}

namespace vela {

class MediaToolProcess;

// Marks a download::DownloadItem that must be announced although it was added
// to the list already finished.
inline constexpr char kAnnouncedDownloadKey[] = "vela_announced_download";

// What to take. Everything that reaches a command line is one of these, so the
// caller cannot pass options of its own.
struct MediaRequest {
  MediaRequest();
  MediaRequest(const MediaRequest&);
  ~MediaRequest();

  GURL url;       // http or https
  GURL referrer;  // may be empty
  bool audio_only = false;
  int height = 0;  // 0: the best
  int item = 0;    // Of several media on a page, from 1.
  // Section in seconds; no section if `end` is 0.
  double start = 0;
  double end = 0;
};

// Finds and downloads the media of pages with yt-dlp and ffmpeg. Nothing here
// uses cookies or accounts of the browser.
class MediaService : public base::SupportsUserData::Data {
 public:
  // `error` is empty on success.
  using InfoCallback =
      base::OnceCallback<void(std::string json, std::string error)>;

  static MediaService* Get(content::BrowserContext* context);

  explicit MediaService(content::BrowserContext& context);
  MediaService(const MediaService&) = delete;
  MediaService& operator=(const MediaService&) = delete;
  ~MediaService() override;

  // Description of the media, as printed by yt-dlp.
  void Describe(const GURL& url, const GURL& referrer, InfoCallback done);

  // Progress is sent to the core extension as velaPrivate.onMediaProgress.
  void Start(const std::string& id, const MediaRequest& request);
  void Cancel(const std::string& id);
  // Shows the finished file on the toolbar, like any new download.
  void Announce(const std::string& id);
  base::ListValue GetTasks() const;

  // See MediaToolUpdater::Check().
  void Update(base::TimeDelta age, base::OnceCallback<void(bool)> done);

 private:
  struct Task;
  struct Question;

  std::vector<std::string> CommonArguments(const GURL& referrer) const;
  Task* FindTask(const std::string& id);
  void Report(const Task& task);
  void FindTool(base::OnceCallback<void(base::FilePath)> done);

  void OnQuestionTool(int question, GURL url, GURL referrer, base::FilePath tool);
  void OnAnswer(int question, int exit_code);

  void OnTaskTool(const std::string& id, base::FilePath tool);
  void OnTaskLine(const std::string& id, const std::string& line);
  void OnTaskExit(const std::string& id, int exit_code);
  void OnMoved(const std::string& id, base::FilePath file, int64_t size);
  void OnDownloadId(const std::string& id, uint32_t download_id);

  const raw_ref<content::BrowserContext> context_;
  const base::FilePath directory_;
  MediaToolUpdater updater_;
  std::map<int, std::unique_ptr<Question>> questions_;
  int next_question_ = 1;
  std::vector<std::unique_ptr<Task>> tasks_;
  base::WeakPtrFactory<MediaService> weak_factory_{this};
};

}  // namespace vela

#endif  // VELA_MEDIA_MEDIA_SERVICE_H_
