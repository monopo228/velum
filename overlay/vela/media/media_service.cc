// Part of Vela.

#include "vela/media/media_service.h"

#include <algorithm>
#include <utility>

#include "base/base_paths.h"
#include "base/files/file_enumerator.h"
#include "base/files/file_util.h"
#include "base/functional/bind.h"
#include "base/path_service.h"
#include "base/strings/strcat.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_split.h"
#include "base/strings/string_util.h"
#include "base/strings/stringprintf.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/thread_pool.h"
#include "base/uuid.h"
#include "base/win/windows_types.h"
#include "components/download/public/common/download_danger_type.h"
#include "components/download/public/common/download_interrupt_reasons.h"
#include "components/download/public/common/download_item.h"
#include "components/prefs/pref_service.h"
#include "components/user_prefs/user_prefs.h"
#include "content/public/browser/browser_context.h"
#include "content/public/browser/download_manager.h"
#include "content/public/browser/storage_partition.h"
#include "content/public/browser/storage_partition_config.h"
#include "vela/extensions/core_events.h"
#include "vela/media/media_tool_process.h"

namespace vela {

namespace {

constexpr char kUserDataKey[] = "vela_media_service";
// chrome/common/pref_names.h, kDownloadDefaultDirectory.
constexpr char kDownloadDirectoryPref[] = "download.default_directory";
constexpr char kProgress[] = "VELA|";
// A section this long is re-encoded to begin and end exactly where asked.
constexpr double kExactSeconds = 15 * 60;
constexpr base::TimeDelta kReportInterval = base::Milliseconds(250);
constexpr size_t kMaxTasks = 20;

base::FilePath ToolsDirectory() {
  base::FilePath path;
  base::PathService::Get(base::DIR_MODULE, &path);
  return path.Append(FILE_PATH_LITERAL("media_tools"));
}

double Number(const std::string& text) {
  double value = 0;
  return base::StringToDouble(text, &value) ? value : 0;
}

// "01:02:03.45" -> seconds.
double Clock(std::string_view text) {
  double seconds = 0;
  for (const std::string& part :
       base::SplitString(text, ":", base::TRIM_WHITESPACE,
                         base::SPLIT_WANT_ALL)) {
    seconds = seconds * 60 + Number(part);
  }
  return seconds;
}

std::string NameOfTime(double seconds) {
  const int whole = static_cast<int>(seconds);
  return whole >= 3600 ? base::StringPrintf("%d.%02d.%02d", whole / 3600,
                                            whole / 60 % 60, whole % 60)
                       : base::StringPrintf("%d.%02d", whole / 60, whole % 60);
}

// The finished file goes next to the other downloads under a free name.
std::pair<base::FilePath, int64_t> MoveResult(const base::FilePath& from,
                                              const base::FilePath& to) {
  base::FilePath best;
  int64_t best_size = 0;
  base::FileEnumerator files(from, /*recursive=*/false,
                             base::FileEnumerator::FILES);
  for (base::FilePath path = files.Next(); !path.empty(); path = files.Next()) {
    const int64_t size = files.GetInfo().GetSize();
    if (!path.MatchesExtension(FILE_PATH_LITERAL(".part")) &&
        !path.MatchesExtension(FILE_PATH_LITERAL(".ytdl")) &&
        size > best_size) {
      best = path;
      best_size = size;
    }
  }
  if (best.empty()) {
    return {};
  }
  const base::FilePath target = base::GetUniquePath(to.Append(best.BaseName()));
  if (target.empty() || !base::Move(best, target)) {
    return {};
  }
  base::DeletePathRecursively(from);
  return {target, best_size};
}

}  // namespace

MediaRequest::MediaRequest() = default;
MediaRequest::MediaRequest(const MediaRequest&) = default;
MediaRequest::~MediaRequest() = default;

struct MediaService::Question {
  InfoCallback done;
  std::string json;
  std::string error;
  std::unique_ptr<MediaToolProcess> process;
};

struct MediaService::Task {
  std::string id;
  MediaRequest request;
  std::string state = "running";  // or finishing, done, error, canceled
  base::FilePath work;            // for unfinished files
  base::FilePath target;
  int part = 0;  // Picture and sound come one after another.
  double percent = 0;
  double received = 0;
  double total = 0;
  double speed = 0;
  std::string error;
  int64_t size = 0;
  int download_id = 0;
  base::TimeTicks reported;
  std::unique_ptr<MediaToolProcess> process;

  bool active() const { return state == "running" || state == "finishing"; }

  base::DictValue ToValue() const {
    return base::DictValue()
        .Set("id", id)
        .Set("url", request.url.spec())
        .Set("state", state)
        .Set("part", part)
        .Set("percent", percent)
        .Set("received", received)
        .Set("total", total)
        .Set("speed", speed)
        .Set("error", error)
        .Set("file", base::WideToUTF8(target.BaseName().value()))
        .Set("size", static_cast<double>(size))
        .Set("downloadId", download_id);
  }
};

// static
MediaService* MediaService::Get(content::BrowserContext* context) {
  auto* service =
      static_cast<MediaService*>(context->GetUserData(kUserDataKey));
  if (!service) {
    auto created = std::make_unique<MediaService>(*context);
    service = created.get();
    context->SetUserData(kUserDataKey, std::move(created));
  }
  return service;
}

MediaService::MediaService(content::BrowserContext& context)
    : context_(context),
      directory_(context.GetPath().Append(FILE_PATH_LITERAL("Vela Media"))),
      updater_(directory_,
               context.GetDefaultStoragePartition()
                   ->GetURLLoaderFactoryForBrowserProcess()) {}

MediaService::~MediaService() = default;

std::vector<std::string> MediaService::CommonArguments(
    const GURL& referrer) const {
  const base::FilePath tools = ToolsDirectory();
  std::vector<std::string> arguments = {
      "--ignore-config",
      "--no-plugin-dirs",
      "--no-playlist",
      "--no-warnings",
      // Added to the title of a page with one video.
      "--replace-in-metadata",
      "title",
      R"(^(.*\S) \(1\)$)",
      R"(\1)",
      "--encoding",
      "utf-8",
      "--socket-timeout",
      "20",
      "--js-runtimes",
      base::StrCat(
          {"deno:", base::WideToUTF8(
                        tools.Append(FILE_PATH_LITERAL("deno.exe")).value())}),
      "--ffmpeg-location",
      base::WideToUTF8(tools.value()),
      "--cache-dir",
      base::WideToUTF8(
          directory_.Append(FILE_PATH_LITERAL("cache")).value()),
  };
  if (referrer.is_valid()) {
    arguments.insert(arguments.end(), {"--referer", referrer.spec()});
  }
  return arguments;
}

void MediaService::FindTool(base::OnceCallback<void(base::FilePath)> done) {
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock(), base::TaskPriority::USER_BLOCKING},
      base::BindOnce(&MediaToolUpdater::Find, directory_), std::move(done));
}

void MediaService::Describe(const GURL& url,
                            const GURL& referrer,
                            InfoCallback done) {
  const int number = next_question_++;
  auto question = std::make_unique<Question>();
  question->done = std::move(done);
  questions_[number] = std::move(question);
  FindTool(base::BindOnce(&MediaService::OnQuestionTool,
                          weak_factory_.GetWeakPtr(), number, url, referrer));
}

void MediaService::OnQuestionTool(int number,
                                  GURL url,
                                  GURL referrer,
                                  base::FilePath tool) {
  Question* const question = questions_[number].get();
  std::vector<std::string> arguments = CommonArguments(referrer);
  arguments.insert(arguments.end(), {"--flat-playlist", "--playlist-items", "1:20",
                    "--dump-single-json", "--", url.spec()});
  question->process = std::make_unique<MediaToolProcess>(
      tool, arguments,
      base::BindRepeating(
          [](Question* question, const std::string& line) {
            if (line.starts_with("{")) {
              question->json = line;
            } else if (line.starts_with("ERROR:")) {
              question->error = line;
            }
          },
          base::Unretained(question)),
      base::BindOnce(&MediaService::OnAnswer, base::Unretained(this), number));
}

void MediaService::OnAnswer(int number, int exit_code) {
  const auto found = questions_.find(number);
  const std::unique_ptr<Question> question = std::move(found->second);
  questions_.erase(found);
  if (question->json.empty() && question->error.empty()) {
    question->error = base::StringPrintf("ERROR: exit code %d", exit_code);
  }
  std::move(question->done)
      .Run(question->json,
           question->json.empty() ? question->error : std::string());
}

MediaService::Task* MediaService::FindTask(const std::string& id) {
  const auto found = std::ranges::find(
      tasks_, id, [](const auto& task) { return task->id; });
  return found == tasks_.end() ? nullptr : found->get();
}

void MediaService::Start(const std::string& id, const MediaRequest& request) {
  if (FindTask(id)) {
    return;
  }
  for (auto it = tasks_.begin();
       tasks_.size() >= kMaxTasks && it != tasks_.end();) {
    it = (*it)->active() ? it + 1 : tasks_.erase(it);
  }
  auto task = std::make_unique<Task>();
  task->id = id;
  task->request = request;
  task->work = user_prefs::UserPrefs::Get(&*context_)
                   ->GetFilePath(kDownloadDirectoryPref)
                   .AppendASCII(base::StrCat(
                       {".velum-",
                        base::Uuid::GenerateRandomV4().AsLowercaseString()}));
  tasks_.push_back(std::move(task));
  FindTool(base::BindOnce(&MediaService::OnTaskTool, weak_factory_.GetWeakPtr(),
                          id));
}

void MediaService::OnTaskTool(const std::string& id, base::FilePath tool) {
  Task* const task = FindTask(id);
  if (!task || !task->active()) {
    return;
  }
  const MediaRequest& request = task->request;
  std::vector<std::string> arguments = CommonArguments(request.referrer);
  const bool section = request.end > request.start;
  // Room for the numbers and the extension in a name of 255 characters.
  std::string name = "%(title).120B";
  if (section) {
    name += base::StrCat({" (", NameOfTime(request.start), " - ",
                          NameOfTime(request.end), ")"});
    arguments.insert(
        arguments.end(),
        {"--download-sections",
         base::StringPrintf("*%.2f-%.2f", request.start, request.end)});
    if (request.end - request.start <= kExactSeconds) {
      arguments.push_back("--force-keyframes-at-cuts");
    }
  }
  arguments.insert(arguments.end(),
                   {"--playlist-items",
                    base::NumberToString(std::max(1, request.item))});
  if (request.audio_only) {
    arguments.insert(arguments.end(),
                     {"--format", "ba/b", "--extract-audio", "--audio-format",
                      "mp3", "--audio-quality", "0", "--embed-metadata"});
  } else {
    // What every player understands comes first.
    arguments.insert(
        arguments.end(),
        {"--format", "bv*+ba/b", "--format-sort",
         request.height
             ? base::StringPrintf("res:%d,vcodec:h264,acodec:aac",
                                  request.height)
             : std::string("res,vcodec:h264,acodec:aac"),
         "--merge-output-format", "mp4/mkv"});
  }
  arguments.insert(
      arguments.end(),
      {"--newline", "--progress", "--progress-delta", "0.2",
       "--progress-template",
       base::StrCat({"download:", kProgress,
                     "%(progress.downloaded_bytes)s|%(progress.total_bytes)s|"
                     "%(progress.total_bytes_estimate)s|%(progress.speed)s"}),
       "--windows-filenames", "--no-mtime", "--output",
       base::StrCat({name, ".%(ext)s"}), "--paths",
       base::WideToUTF8(task->work.value()), "--", request.url.spec()});
  task->process = std::make_unique<MediaToolProcess>(
      tool, arguments,
      base::BindRepeating(&MediaService::OnTaskLine, base::Unretained(this),
                          id),
      base::BindOnce(&MediaService::OnTaskExit, base::Unretained(this), id));
  Report(*task);
}

void MediaService::OnTaskLine(const std::string& id, const std::string& line) {
  Task* const task = FindTask(id);
  if (!task || !task->active()) {
    return;
  }
  const double length = task->request.end - task->request.start;
  if (line.starts_with(kProgress)) {
    const std::vector<std::string> parts = base::SplitString(
        line, "|", base::TRIM_WHITESPACE, base::SPLIT_WANT_ALL);
    if (parts.size() < 5) {
      return;
    }
    task->received = Number(parts[1]);
    task->total = std::max(Number(parts[2]), Number(parts[3]));
    task->speed = Number(parts[4]);
    if (task->total > 0) {
      task->percent = std::min(100.0, task->received / task->total * 100);
    }
  } else if (const size_t at = line.find(" time=");
             at != std::string::npos && length > 0) {
    // ffmpeg takes sections itself.
    const double done = Clock(line.substr(at + 6, line.find(' ', at + 6) - at - 6));
    task->percent = std::clamp(done / length * 100, 0.0, 100.0);
  } else if (line.starts_with("[download] Destination:")) {
    ++task->part;
    task->percent = task->received = task->total = 0;
  } else if (line.starts_with("[Merger]") ||
             line.starts_with("[ExtractAudio]") ||
             line.starts_with("[VideoRemuxer]")) {
    task->state = "finishing";
  } else if (line.starts_with("ERROR:")) {
    task->error = line;
  } else {
    return;
  }
  if (base::TimeTicks::Now() - task->reported >= kReportInterval) {
    task->reported = base::TimeTicks::Now();
    Report(*task);
  }
}

void MediaService::OnTaskExit(const std::string& id, int exit_code) {
  Task* const task = FindTask(id);
  if (!task || !task->active()) {
    return;
  }
  if (exit_code != 0) {
    if (task->error.empty()) {
      task->error = base::StringPrintf("ERROR: exit code %d", exit_code);
    }
    OnMoved(id, base::FilePath(), 0);
    return;
  }
  task->state = "finishing";
  Report(*task);
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock()},
      base::BindOnce(&MoveResult, task->work, task->work.DirName()),
      base::BindOnce(
          [](base::WeakPtr<MediaService> self, const std::string& id,
             std::pair<base::FilePath, int64_t> result) {
            if (self) {
              self->OnMoved(id, result.first, result.second);
            }
          },
          weak_factory_.GetWeakPtr(), id));
}

void MediaService::OnMoved(const std::string& id,
                           base::FilePath file,
                           int64_t size) {
  Task* const task = FindTask(id);
  if (!task || !task->active()) {
    return;
  }
  if (file.empty()) {
    task->state = "error";
    if (task->error.empty()) {
      task->error = "ERROR: no file";
    }
    base::ThreadPool::PostTask(
        FROM_HERE, {base::MayBlock()},
        base::BindOnce(base::IgnoreResult(&base::DeletePathRecursively),
                       task->work));
    Report(*task);
    return;
  }
  task->target = file;
  task->size = size;
  context_->GetDownloadManager()->GetNextId(base::BindOnce(
      &MediaService::OnDownloadId, weak_factory_.GetWeakPtr(), id));
}

void MediaService::OnDownloadId(const std::string& id, uint32_t download_id) {
  Task* const task = FindTask(id);
  if (!task) {
    return;
  }
  // The file joins the list of downloads like any other.
  const base::Time now = base::Time::Now();
  const std::string mime = task->request.audio_only ? "audio/mpeg" : "video/mp4";
  context_->GetDownloadManager()->CreateDownloadItem(
      base::Uuid::GenerateRandomV4().AsLowercaseString(), download_id,
      task->target, task->target, {task->request.url}, task->request.referrer,
      content::StoragePartitionConfig::CreateDefault(&*context_),
      task->request.url, GURL(), std::nullopt, mime, mime, now, now,
      std::string(), std::string(), task->size, task->size, std::string(),
      download::DownloadItem::COMPLETE,
      download::DOWNLOAD_DANGER_TYPE_NOT_DANGEROUS,
      download::DOWNLOAD_INTERRUPT_REASON_NONE, /*opened=*/false, now,
      /*transient=*/false, {}, task->target.BaseName());
  task->download_id = download_id;
  task->percent = 100;
  task->state = "done";
  Report(*task);
}

void MediaService::Cancel(const std::string& id) {
  Task* const task = FindTask(id);
  if (!task || !task->active()) {
    return;
  }
  task->state = "canceled";
  task->process.reset();
  // The programs need a moment to let the files go.
  base::ThreadPool::PostDelayedTask(
      FROM_HERE, {base::MayBlock()},
      base::BindOnce(base::IgnoreResult(&base::DeletePathRecursively),
                     task->work),
      base::Seconds(1));
  Report(*task);
}

void MediaService::Announce(const std::string& id) {
  Task* const task = FindTask(id);
  download::DownloadItem* const item =
      task && task->state == "done"
          ? context_->GetDownloadManager()->GetDownload(task->download_id)
          : nullptr;
  if (!item) {
    return;
  }
  item->SetUserData(kAnnouncedDownloadKey,
                    std::make_unique<base::SupportsUserData::Data>());
  item->UpdateObservers();  // The toolbar learns of it...
  item->UpdateObservers();  // ...and that it is finished.
}

base::ListValue MediaService::GetTasks() const {
  base::ListValue list;
  for (const auto& task : tasks_) {
    list.Append(task->ToValue());
  }
  return list;
}

void MediaService::Update(base::TimeDelta age,
                          base::OnceCallback<void(bool)> done) {
  updater_.Check(age, std::move(done));
}

void MediaService::Report(const Task& task) {
  DispatchToCore(&*context_, kMediaProgress,
                 base::ListValue().Append(task.ToValue()));
}

}  // namespace vela
