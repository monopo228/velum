// Part of Vela.

#ifndef VELA_MEDIA_MEDIA_TOOL_PROCESS_H_
#define VELA_MEDIA_MEDIA_TOOL_PROCESS_H_

#include <memory>
#include <string>
#include <vector>

#include "base/files/file_path.h"
#include "base/functional/callback.h"
#include "base/memory/ref_counted.h"
#include "base/memory/weak_ptr.h"
#include "base/win/scoped_handle.h"

namespace vela {

// A console program started without a window. It and everything it starts end
// together with this object, and with the browser whatever happens to it.
class MediaToolProcess {
 public:
  // Every line of the output, also those that rewrite themselves (\r).
  using LineCallback = base::RepeatingCallback<void(const std::string&)>;
  // -1 if the program could not be started.
  using ExitCallback = base::OnceCallback<void(int exit_code)>;

  MediaToolProcess(const base::FilePath& program,
                   const std::vector<std::string>& arguments,
                   LineCallback on_line,
                   ExitCallback on_exit);
  MediaToolProcess(const MediaToolProcess&) = delete;
  MediaToolProcess& operator=(const MediaToolProcess&) = delete;
  ~MediaToolProcess();

 private:
  struct Job;

  void OnLines(std::vector<std::string> lines);
  void OnExit(int exit_code);

  LineCallback on_line_;
  ExitCallback on_exit_;
  scoped_refptr<Job> job_;
  base::WeakPtrFactory<MediaToolProcess> weak_factory_{this};
};

}  // namespace vela

#endif  // VELA_MEDIA_MEDIA_TOOL_PROCESS_H_
