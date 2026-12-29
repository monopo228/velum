// Part of Vela.

#include "vela/media/media_tool_updater.h"

#include <algorithm>
#include <optional>
#include <utility>

#include "base/base64.h"
#include "base/base_paths.h"
#include "base/files/file_enumerator.h"
#include "base/files/file_util.h"
#include "base/functional/bind.h"
#include "base/json/json_reader.h"
#include "base/path_service.h"
#include "base/strings/strcat.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_split.h"
#include "base/strings/string_util.h"
#include "base/task/thread_pool.h"
#include "base/values.h"
#include "crypto/keypair.h"
#include "crypto/sha2.h"
#include "crypto/sign.h"
#include "net/traffic_annotation/network_traffic_annotation.h"
#include "services/network/public/cpp/resource_request.h"
#include "services/network/public/cpp/shared_url_loader_factory.h"
#include "services/network/public/cpp/simple_url_loader.h"
#include "url/gurl.h"
#include "vela/media/media_tool_process.h"

namespace vela {

namespace {

constexpr char kLatest[] =
    "https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest";
constexpr char kFiles[] =
    "https://github.com/yt-dlp/yt-dlp/releases/download/";

// AC0C BBE6 848D 6A87 3464 AF4E 57CF 6593 3B5A 7581, public.key of yt-dlp as
// SubjectPublicKeyInfo.
constexpr char kKey[] =
    "MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEA9Kxfc4xjwLdLYZbeQtXm83HAFV"
    "+zW9b/nqkI5PlhGXUxE1QoN1gDOZ4AK5R3Zv32as1IDvqQGKwetBinoO331A3/ktFxShGX"
    "XkS2HgGqqioUom1WpQ47zgTs7bt1utOxyxE0AKgO8Ez7iLdlqpqS+tDSHMq9uy8apoHTd5"
    "jb2doizvmz9Jykfwvj4BPR+MrcsA2tdszMej5mQp1Tjjrul2RBZnVMcXUPXxQ6nfS3ASmN"
    "iwznEmKNbGmNGFomVh7c1aGbtZDs450uRY6v8gRySyJgx+6TcR5u7Pz52rq6ZkBbQxa7pL"
    "ftpYQ56SlJhq/yP9yB6h/1/vZz6EuLoqkOR6W5QfASvuFn6WohIO+S577jj32SDymMl2v9"
    "AO0KIzMIDqw/PKM0/lQpCpJCfoo12e4BzY5nAWlHSiu3wyBDmCOty8nOkFpBkE4oBX30lF"
    "1hwwjvWlzYT93o6hVoBjLQlLK25HCZFrlmO6uQEcv9OR20jNyuA1PXqrZ8ZoldVkPJ17iP"
    "SYCUEb4eT05J8uS7cas3Jqr1jvU4xwW67NeATxDvX3F8Si/whQW81w0r7wIAK3aqpTKJ3E"
    "P8onE5Xy+qsyfBChYqlteEDE3QJ+krrmU6HVwk4iJ8KE+1o47hTyinb3x9Rj+G56nc058y"
    "8QkgyBLX8nz7CF/vRiOyZJP82Y0CAwEAAQ==";

constexpr net::NetworkTrafficAnnotationTag kTraffic =
    net::DefineNetworkTrafficAnnotation("vela_media_tool_update", R"(
        semantics {
          sender: "Vela media downloads"
          description: "Checks for a new release of yt-dlp and downloads it."
          trigger: "The user opens the window for downloading media."
          data: "None."
          destination: OTHER
        }
        policy {
          cookies_allowed: NO
          setting: "Happens only when the feature is used."
          policy_exception_justification: "Personal browser."
        })");

// "2026.12.12" or "2026.12.12.1": the names become a path and an address.
bool IsVersion(std::string_view text) {
  return text.size() >= 10 && text.size() <= 24 &&
         std::ranges::all_of(text, [](char c) {
           return base::IsAsciiDigit(c) || c == '.';
         });
}

base::FilePath BundledTools() {
  base::FilePath path;
  base::PathService::Get(base::DIR_MODULE, &path);
  return path.Append(FILE_PATH_LITERAL("media_tools"));
}

std::string BundledVersion() {
  std::string version;
  base::ReadFileToStringWithMaxSize(
      BundledTools().Append(FILE_PATH_LITERAL("yt-dlp.version")), &version, 64);
  return std::string(base::TrimWhitespaceASCII(version, base::TRIM_ALL));
}

// Our copies are <directory>/<version>/yt-dlp.exe.
std::string NewestCopy(const base::FilePath& directory) {
  std::string newest;
  base::FileEnumerator folders(directory, /*recursive=*/false,
                               base::FileEnumerator::DIRECTORIES);
  for (base::FilePath path = folders.Next(); !path.empty();
       path = folders.Next()) {
    const std::string name = path.BaseName().MaybeAsASCII();
    if (IsVersion(name) && name > newest &&
        base::PathExists(path.Append(FILE_PATH_LITERAL("yt-dlp.exe")))) {
      newest = name;
    }
  }
  return newest;
}

base::FilePath Store(const base::FilePath& directory, std::string program) {
  const base::FilePath trial = directory.Append(FILE_PATH_LITERAL("trial"));
  const base::FilePath file = trial.Append(FILE_PATH_LITERAL("yt-dlp.exe"));
  base::DeletePathRecursively(trial);
  return base::CreateDirectory(trial) && base::WriteFile(file, program)
             ? file
             : base::FilePath();
}

bool Promote(const base::FilePath& directory, const std::string& version) {
  const std::string previous = NewestCopy(directory);
  const base::FilePath target = directory.AppendASCII(version);
  base::DeletePathRecursively(target);
  if (!base::Move(directory.Append(FILE_PATH_LITERAL("trial")), target)) {
    return false;
  }
  // The one used until now may still be running; older ones are not needed.
  base::FileEnumerator folders(directory, /*recursive=*/false,
                               base::FileEnumerator::DIRECTORIES);
  for (base::FilePath path = folders.Next(); !path.empty();
       path = folders.Next()) {
    const std::string name = path.BaseName().MaybeAsASCII();
    if (IsVersion(name) && name != version && name != previous) {
      base::DeletePathRecursively(path);
    }
  }
  return true;
}

}  // namespace

bool IsSignedByYtDlp(std::string_view text,
                     base::span<const uint8_t> signature) {
  // Packet header, then: version, type, key algorithm, hash algorithm, size of
  // the signed part, that part, size of the unsigned part, that part, two bytes
  // of the hash and the number.
  const auto number = [&](size_t at, size_t bytes) -> std::optional<size_t> {
    if (at + bytes > signature.size()) {
      return std::nullopt;
    }
    size_t value = 0;
    for (const uint8_t byte : signature.subspan(at, bytes)) {
      value = value << 8 | byte;
    }
    return value;
  };
  if (signature.size() < 32 || signature[0] != 0x89 ||
      number(1, 2) != signature.size() - 3) {
    return false;
  }
  signature = signature.subspan(3u);
  if (signature[0] != 4 || signature[1] != 0 || signature[2] != 1 ||
      signature[3] != 10) {
    return false;
  }
  const size_t head = 6 + *number(4, 2);
  const std::optional<size_t> loose = number(head, 2);
  if (!loose) {
    return false;
  }
  const size_t body = head + 2 + *loose + 2;
  const std::optional<size_t> bits = number(body, 2);
  constexpr size_t kSize = 512;
  if (!bits || body + 2 + (*bits + 7) / 8 != signature.size() ||
      *bits > kSize * 8) {
    return false;
  }
  std::vector<uint8_t> value(kSize - (*bits + 7) / 8, 0);
  const auto digits = signature.subspan(body + 2);
  value.insert(value.end(), digits.begin(), digits.end());

  std::vector<uint8_t> data(text.begin(), text.end());
  const auto signed_part = signature.first(head);
  data.insert(data.end(), signed_part.begin(), signed_part.end());
  for (const uint8_t byte :
       {4, 255, 0, 0, static_cast<int>(head >> 8), static_cast<int>(head & 255)}) {
    data.push_back(byte);
  }
  const std::optional<std::vector<uint8_t>> der = base::Base64Decode(kKey);
  const std::optional<crypto::keypair::PublicKey> key =
      crypto::keypair::PublicKey::FromSubjectPublicKeyInfo(*der);
  return key && crypto::sign::Verify(crypto::sign::RSA_PKCS1_SHA512, *key, data,
                                     value);
}

MediaToolUpdater::MediaToolUpdater(
    const base::FilePath& directory,
    scoped_refptr<network::SharedURLLoaderFactory> loaders)
    : directory_(directory), loaders_(std::move(loaders)) {}

MediaToolUpdater::~MediaToolUpdater() = default;

// static
base::FilePath MediaToolUpdater::Find(const base::FilePath& directory) {
  const std::string copy = NewestCopy(directory);
  return (copy > BundledVersion() ? directory.AppendASCII(copy)
                                  : BundledTools())
      .Append(FILE_PATH_LITERAL("yt-dlp.exe"));
}

void MediaToolUpdater::Check(base::TimeDelta age,
                             base::OnceCallback<void(bool)> done) {
  waiting_.push_back(std::move(done));
  if (waiting_.size() > 1) {
    return;
  }
  if (base::Time::Now() - checked_ < age) {
    Finish(false);
    return;
  }
  checked_ = base::Time::Now();
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock()},
      base::BindOnce(
          [](const base::FilePath& directory) {
            return std::max(NewestCopy(directory), BundledVersion());
          },
          directory_),
      base::BindOnce(&MediaToolUpdater::OnCurrent, weak_factory_.GetWeakPtr()));
}

void MediaToolUpdater::Fetch(const std::string& url, size_t limit, Body done) {
  auto request = std::make_unique<network::ResourceRequest>();
  request->url = GURL(url);
  request->credentials_mode = network::mojom::CredentialsMode::kOmit;
  loader_ = network::SimpleURLLoader::Create(std::move(request), kTraffic);
  loader_->SetTimeoutDuration(base::Minutes(5));
  // The program is larger than DownloadToString() accepts.
  loader_->DownloadToStringOfUnboundedSizeUntilCrashAndDie(
      loaders_.get(),
      base::BindOnce(
          [](Body done, size_t limit, std::optional<std::string> body) {
            std::move(done).Run(body && body->size() <= limit
                                    ? std::move(*body)
                                    : std::string());
          },
          std::move(done), limit));
}

void MediaToolUpdater::OnCurrent(std::string version) {
  current_ = std::move(version);
  Fetch(kLatest, 4 * 1024 * 1024,
        base::BindOnce(&MediaToolUpdater::OnRelease,
                       weak_factory_.GetWeakPtr()));
}

void MediaToolUpdater::OnRelease(std::string json) {
  const std::optional<base::DictValue> release =
      base::JSONReader::ReadDict(json, base::JSON_PARSE_RFC);
  const std::string* tag = release ? release->FindString("tag_name") : nullptr;
  if (!tag || !IsVersion(*tag) || *tag <= current_) {
    Finish(false);
    return;
  }
  wanted_ = *tag;
  Fetch(base::StrCat({kFiles, wanted_, "/SHA2-256SUMS"}), 64 * 1024,
        base::BindOnce(&MediaToolUpdater::OnSums, weak_factory_.GetWeakPtr()));
}

void MediaToolUpdater::OnSums(std::string sums) {
  sums_ = std::move(sums);
  Fetch(base::StrCat({kFiles, wanted_, "/SHA2-256SUMS.sig"}), 64 * 1024,
        base::BindOnce(&MediaToolUpdater::OnSignature,
                       weak_factory_.GetWeakPtr()));
}

void MediaToolUpdater::OnSignature(std::string signature) {
  hash_.clear();
  if (IsSignedByYtDlp(sums_, base::as_byte_span(signature))) {
    for (const std::string& line :
         base::SplitString(sums_, "\r\n", base::TRIM_WHITESPACE,
                           base::SPLIT_WANT_NONEMPTY)) {
      const std::vector<std::string> parts = base::SplitString(
          line, " *", base::TRIM_WHITESPACE, base::SPLIT_WANT_NONEMPTY);
      if (parts.size() == 2 && parts[1] == "yt-dlp.exe") {
        hash_ = base::ToLowerASCII(parts[0]);
      }
    }
  }
  if (hash_.empty()) {
    LOG(ERROR) << "yt-dlp " << wanted_ << ": the signature is not valid";
    Finish(false);
    return;
  }
  Fetch(base::StrCat({kFiles, wanted_, "/yt-dlp.exe"}), 100 * 1024 * 1024,
        base::BindOnce(&MediaToolUpdater::OnProgram,
                       weak_factory_.GetWeakPtr()));
}

void MediaToolUpdater::OnProgram(std::string program) {
  if (base::ToLowerASCII(base::HexEncode(
          crypto::SHA256Hash(base::as_byte_span(program)))) != hash_) {
    LOG(ERROR) << "yt-dlp " << wanted_ << ": the hash does not match";
    Finish(false);
    return;
  }
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock()},
      base::BindOnce(&Store, directory_, std::move(program)),
      base::BindOnce(&MediaToolUpdater::OnStored, weak_factory_.GetWeakPtr()));
}

void MediaToolUpdater::OnStored(base::FilePath trial) {
  if (trial.empty()) {
    Finish(false);
    return;
  }
  answer_.clear();
  trial_ = std::make_unique<MediaToolProcess>(
      trial, std::vector<std::string>{"--ignore-config", "--version"},
      base::BindRepeating(
          [](MediaToolUpdater* self, const std::string& line) {
            self->answer_ = line;
          },
          base::Unretained(this)),
      base::BindOnce(&MediaToolUpdater::OnTried, base::Unretained(this),
                     trial));
}

void MediaToolUpdater::OnTried(base::FilePath trial, int exit_code) {
  // The signature says who made the program, not that it is the wanted one.
  if (exit_code != 0 || answer_ != wanted_) {
    LOG(ERROR) << "yt-dlp " << wanted_ << " does not work";
    Finish(false);
    return;
  }
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE, {base::MayBlock()},
      base::BindOnce(&Promote, directory_, wanted_),
      base::BindOnce(&MediaToolUpdater::Finish, weak_factory_.GetWeakPtr()));
}

void MediaToolUpdater::Finish(bool updated) {
  for (auto& done : std::exchange(waiting_, {})) {
    std::move(done).Run(updated);
  }
}

}  // namespace vela
