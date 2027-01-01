// Part of Vela.

#ifndef CHROME_BROWSER_EXTENSIONS_API_VELA_PRIVATE_VELA_PRIVATE_API_H_
#define CHROME_BROWSER_EXTENSIONS_API_VELA_PRIVATE_VELA_PRIVATE_API_H_

#include "extensions/browser/extension_function.h"

namespace extensions {

class VelaPrivateSetTranslationFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.setTranslation", UNKNOWN)

 private:
  ~VelaPrivateSetTranslationFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateGetQuickButtonFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.getQuickButton", UNKNOWN)

 private:
  ~VelaPrivateGetQuickButtonFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateSetQuickButtonFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.setQuickButton", UNKNOWN)

 private:
  ~VelaPrivateSetQuickButtonFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateGetGlassFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.getGlass", UNKNOWN)

 private:
  ~VelaPrivateGetGlassFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateGetSelectionOptionsFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.getSelectionOptions", UNKNOWN)

 private:
  ~VelaPrivateGetSelectionOptionsFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateSetSelectionOptionsFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.setSelectionOptions", UNKNOWN)

 private:
  ~VelaPrivateSetSelectionOptionsFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateSetPageTranslatedFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.setPageTranslated", UNKNOWN)

 private:
  ~VelaPrivateSetPageTranslatedFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateGetAcceptedTermsFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.getAcceptedTerms", UNKNOWN)

 private:
  ~VelaPrivateGetAcceptedTermsFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateDescribeMediaFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.describeMedia", UNKNOWN)

 private:
  ~VelaPrivateDescribeMediaFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateStartMediaFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.startMedia", UNKNOWN)

 private:
  ~VelaPrivateStartMediaFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateCancelMediaFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.cancelMedia", UNKNOWN)

 private:
  ~VelaPrivateCancelMediaFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateAnnounceMediaFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.announceMedia", UNKNOWN)

 private:
  ~VelaPrivateAnnounceMediaFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateGetMediaTasksFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.getMediaTasks", UNKNOWN)

 private:
  ~VelaPrivateGetMediaTasksFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateUpdateMediaToolsFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.updateMediaTools", UNKNOWN)

 private:
  ~VelaPrivateUpdateMediaToolsFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateGetUpdateStateFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.getUpdateState", UNKNOWN)

 private:
  ~VelaPrivateGetUpdateStateFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateCheckForUpdateFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.checkForUpdate", UNKNOWN)

 private:
  ~VelaPrivateCheckForUpdateFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateSetAutomaticUpdatesFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.setAutomaticUpdates", UNKNOWN)

 private:
  ~VelaPrivateSetAutomaticUpdatesFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateRestartBrowserFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.restartBrowser", UNKNOWN)

 private:
  ~VelaPrivateRestartBrowserFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateSetSyncStateFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.setSyncState", UNKNOWN)

 private:
  ~VelaPrivateSetSyncStateFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateSetPasswordKeyFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.setPasswordKey", UNKNOWN)

 private:
  ~VelaPrivateSetPasswordKeyFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateExportPasswordsFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.exportPasswords", UNKNOWN)

 private:
  ~VelaPrivateExportPasswordsFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateImportPasswordsFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.importPasswords", UNKNOWN)

 private:
  ~VelaPrivateImportPasswordsFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateFindBrowsersFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.findBrowsers", UNKNOWN)

 private:
  ~VelaPrivateFindBrowsersFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateReadBrowserFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.readBrowser", UNKNOWN)

 private:
  ~VelaPrivateReadBrowserFunction() override = default;

  ResponseAction Run() override;
};

class VelaPrivateImportHistoryFunction : public ExtensionFunction {
 public:
  DECLARE_EXTENSION_FUNCTION("velaPrivate.importHistory", UNKNOWN)

 private:
  ~VelaPrivateImportHistoryFunction() override = default;

  ResponseAction Run() override;
};

}  // namespace extensions

#endif  // CHROME_BROWSER_EXTENSIONS_API_VELA_PRIVATE_VELA_PRIVATE_API_H_
