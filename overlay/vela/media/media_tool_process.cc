// Part of Vela.

#include "vela/media/media_tool_process.h"

#include <windows.h>

#include <array>
#include <optional>
#include <utility>

#include "base/command_line.h"
#include "base/functional/bind.h"
#include "base/process/launch.h"
#include "base/process/process.h"
#include "base/strings/strcat.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/bind_post_task.h"
#include "base/task/thread_pool.h"
#include "base/threading/scoped_blocking_call.h"

namespace vela {

namespace {

constexpr size_t kLongestLine = 32 * 1024 * 1024;  // Descriptions are one line.

using LinesCallback = base::RepeatingCallback<void(std::vector<std::string>)>;

}  // namespace

// Closing the handle of a job ends all of its processes.
struct MediaToolProcess::Job : base::RefCountedThreadSafe<Job> {
  base::win::ScopedHandle handle;

 private:
  friend class base::RefCountedThreadSafe<Job>;
  ~Job() = default;
};

namespace {

int RunAndRead(HANDLE job, base::CommandLine command, LinesCallback on_lines) {
  base::ScopedBlockingCall blocking(FROM_HERE, base::BlockingType::WILL_BLOCK);
  SECURITY_ATTRIBUTES inheritable = {sizeof(inheritable), nullptr, TRUE};
  HANDLE read_handle = nullptr;
  HANDLE write_handle = nullptr;
  if (!::CreatePipe(&read_handle, &write_handle, &inheritable, 1 << 16)) {
    return -1;
  }
  base::win::ScopedHandle read(read_handle);
  base::win::ScopedHandle write(write_handle);
  ::SetHandleInformation(read.get(), HANDLE_FLAG_INHERIT, 0);
  base::win::ScopedHandle nothing(
      ::CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE,
                    &inheritable, OPEN_EXISTING, 0, nullptr));

  base::LaunchOptions options;
  options.start_hidden = true;
  options.stdin_handle = nothing.get();
  options.stdout_handle = write.get();
  options.stderr_handle = write.get();
  options.handles_to_inherit = {nothing.get(), write.get()};
  options.job_handle = job;
  options.current_directory = command.GetProgram().DirName();
  base::Process process = base::LaunchProcess(command, options);
  write.Close();
  if (!process.IsValid()) {
    return -1;
  }

  std::string rest;
  std::array<char, 1 << 16> buffer;
  DWORD count = 0;
  while (::ReadFile(read.get(), buffer.data(), buffer.size(), &count,
                    nullptr) &&
         count) {
    std::vector<std::string> lines;
    for (const char c : base::span(buffer).first(count)) {
      if (c == '\n' || c == '\r') {
        if (!rest.empty()) {
          lines.push_back(std::exchange(rest, std::string()));
        }
      } else if (rest.size() < kLongestLine) {
        rest.push_back(c);
      }
    }
    if (!lines.empty()) {
      on_lines.Run(std::move(lines));
    }
  }
  if (!rest.empty()) {
    on_lines.Run({std::move(rest)});
  }
  int exit_code = -1;
  process.WaitForExit(&exit_code);
  return exit_code;
}

}  // namespace

MediaToolProcess::MediaToolProcess(const base::FilePath& program,
                                   const std::vector<std::string>& arguments,
                                   LineCallback on_line,
                                   ExitCallback on_exit)
    : on_line_(std::move(on_line)),
      on_exit_(std::move(on_exit)),
      job_(base::MakeRefCounted<Job>()) {
  job_->handle.Set(::CreateJobObjectW(nullptr, nullptr));
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits = {};
  limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  ::SetInformationJobObject(job_->handle.get(),
                            JobObjectExtendedLimitInformation, &limits,
                            sizeof(limits));

  base::CommandLine command(program);
  for (const std::string& argument : arguments) {
    command.AppendArgNative(base::UTF8ToWide(argument));
  }
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE,
      {base::MayBlock(), base::TaskPriority::USER_VISIBLE,
       base::TaskShutdownBehavior::CONTINUE_ON_SHUTDOWN},
      base::BindOnce(
          [](scoped_refptr<Job> job, base::CommandLine command,
             LinesCallback on_lines) {
            return RunAndRead(job->handle.get(), std::move(command),
                              std::move(on_lines));
          },
          job_, std::move(command),
          base::BindPostTaskToCurrentDefault(base::BindRepeating(
              &MediaToolProcess::OnLines, weak_factory_.GetWeakPtr()))),
      base::BindOnce(&MediaToolProcess::OnExit, weak_factory_.GetWeakPtr()));
}

MediaToolProcess::~MediaToolProcess() {
  // The reading thread keeps the handle too, so ask in words.
  ::TerminateJobObject(job_->handle.get(), 1);
}

void MediaToolProcess::OnLines(std::vector<std::string> lines) {
  const base::WeakPtr<MediaToolProcess> self = weak_factory_.GetWeakPtr();
  for (const std::string& line : lines) {
    on_line_.Run(line);
    if (!self) {
      return;
    }
  }
}

void MediaToolProcess::OnExit(int exit_code) {
  std::move(on_exit_).Run(exit_code);
}

}  // namespace vela
