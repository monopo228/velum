// Part of Vela.

#include "vela/extensions/selection_menu_observer.h"

#include <algorithm>
#include <utility>

#include "base/functional/bind.h"
#include "base/i18n/time_formatting.h"
#include "base/strings/strcat.h"
#include "base/strings/utf_string_conversions.h"
#include "base/time/time.h"
#include "components/prefs/pref_service.h"
#include "components/renderer_context_menu/render_view_context_menu_proxy.h"
#include "components/user_prefs/user_prefs.h"
#include "content/public/browser/browser_context.h"
#include "content/public/browser/context_menu_params.h"
#include "content/public/browser/page_navigator.h"
#include "content/public/browser/web_contents.h"
#include "third_party/blink/public/mojom/forms/form_control_type.mojom.h"
#include "ui/base/clipboard/clipboard_buffer.h"
#include "ui/base/clipboard/scoped_clipboard_writer.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/window_open_disposition.h"
#include "url/gurl.h"
#include "vela/selection/options.h"
#include "vela/selection/rates.h"
#include "vela/text/text.h"

namespace vela {
namespace {

using selection::Kind;
using selection::RateService;

// "2026-12-29" as the user writes dates.
std::u16string ShowDate(const std::string& date) {
  base::Time time;
  return base::Time::FromUTCString((date + " 12:00:00").c_str(), &time)
             ? base::TimeFormatShortDateNumeric(time)
             : std::u16string();
}

bool HasCyrillic(const std::u16string& text) {
  return std::ranges::any_of(
      text, [](char16_t c) { return c >= 0x0400 && c <= 0x04FF; });
}

}  // namespace

SelectionMenuObserver::SelectionMenuObserver(RenderViewContextMenuProxy* proxy)
    : proxy_(proxy) {}

SelectionMenuObserver::~SelectionMenuObserver() = default;

void SelectionMenuObserver::SetRenderer(size_t row, Renderer renderer) {
  if (row < results_.size()) {
    renderers_[row] = std::move(renderer);
    renderers_[row].Run(results_[row]);
  }
}

void SelectionMenuObserver::InitMenu(const content::ContextMenuParams& params) {
  if (params.selection_text.empty() ||
      params.form_control_type ==
          blink::mojom::FormControlType::kInputPassword) {
    return;
  }
  selection::Options options = selection::ReadOptions(
      *user_prefs::UserPrefs::Get(proxy_->GetBrowserContext()));
  if (!options.enabled) {
    return;
  }
  selection::Context& context = options.context;
  context.page_language = page_language_;
  context.host =
      (params.frame_url.is_empty() ? params.page_url : params.frame_url)
          .GetHost();
  context.now = base::Time::Now();
  found_ = selection::Recognize(params.selection_text, context);
  if (!found_) {
    return;
  }
  map_ = options.map;

  switch (found_->kind) {
    case Kind::kMoney:
      for (const std::string& code : options.currencies) {
        if (code != found_->currency && currencies_.size() < kResultItems) {
          currencies_.push_back(code);
        }
      }
      results_.resize(currencies_.size());
      rates_ = RateService::Get().Refresh(base::BindRepeating(
          &SelectionMenuObserver::ShowMoney, base::Unretained(this)));
      ShowMoney();
      break;
    case Kind::kUnit:
      Add(Text(u"Другие единицы"));
      break;
    case Kind::kMath:
      Add(Text(u"Результат"));
      break;
    case Kind::kTime:
      Add(Text(u"По вашему времени"));
      break;
    case Kind::kPhone:
      Add(Text(u"Копировать номер"));
      break;
    case Kind::kEmail:
      Add(Text(u"Написать письмо"), MenuResult::Press::kOpen);
      break;
    case Kind::kPlace:
    case Kind::kAddress:
      Add(Text(u"Показать на карте"), MenuResult::Press::kOpen);
      break;
    case Kind::kScript: {
      const bool cyrillic = HasCyrillic(found_->text);
      if (params.is_editable) {
        Add(cyrillic ? Text(u"Заменить на кириллицу")
                     : Text(u"Заменить на латиницу"),
            MenuResult::Press::kReplace);
      } else {
        Add(cyrillic ? Text(u"Копировать кириллицей")
                     : Text(u"Копировать латиницей"));
      }
      break;
    }
  }

  proxy_->AddSeparator();
  for (size_t i = 0; i < results_.size(); ++i) {
    proxy_->AddMenuItem(kFirstResultItem + static_cast<int>(i),
                        std::u16string());
  }
}

void SelectionMenuObserver::ShowMoney() {
  const RateService& service = RateService::Get();
  for (size_t i = 0; i < results_.size(); ++i) {
    MenuResult& result = results_[i];
    result = MenuResult();
    std::u16string text;
    for (double amount : found_->amounts) {
      const std::optional<double> value =
          service.Convert(amount, found_->currency, currencies_[i]);
      if (!value) {
        text.clear();
        break;
      }
      text += (text.empty() ? u"" : u" – ") +
              selection::ShowMoney(*value, currencies_[i]);
    }
    result.ready = !text.empty();
    result.text = result.ready           ? text
                  : service.is_loading() ? Text(u"Узнаю курс…")
                                         : Text(u"Курс не получен");
    if (i == 0) {
      result.caption = Text(u"Валюта");
      if (result.ready) {
        base::StrAppend(
            &result.caption,
            {u" · ", Text(u"курс на"), u" ",
             ShowDate(service.DateOf(found_->currency, currencies_[i]))});
      }
    } else if (!result.ready) {
      result.text = u"…";
    }
    if (renderers_[i]) {
      renderers_[i].Run(result);
    }
  }
}

bool SelectionMenuObserver::IsCommandIdSupported(int command_id) {
  return command_id >= kFirstResultItem && command_id <= kLastResultItem;
}

bool SelectionMenuObserver::IsCommandIdEnabled(int command_id) {
  const size_t row = static_cast<size_t>(command_id - kFirstResultItem);
  return row >= results_.size() || results_[row].ready;
}

void SelectionMenuObserver::ExecuteCommand(int command_id) {
  const size_t row = static_cast<size_t>(command_id - kFirstResultItem);
  if (row >= results_.size() || !results_[row].ready) {
    return;
  }
  switch (results_[row].press) {
    case MenuResult::Press::kOpen:
      Open(found_->kind == Kind::kEmail
               ? GURL("mailto:" + found_->target)
               : selection::MapAddress(map_, found_->target));
      return;
    case MenuResult::Press::kReplace:
      // Like typing: Ctrl + Z brings the old text back.
      proxy_->GetWebContents()->Replace(found_->text);
      return;
    case MenuResult::Press::kCopy:
      ui::ScopedClipboardWriter(ui::ClipboardBuffer::kCopyPaste)
          .WriteText(found_->kind == Kind::kPhone
                         ? base::UTF8ToUTF16(found_->plain)
                         : results_[row].text);
  }
}

void SelectionMenuObserver::Add(const std::u16string& caption,
                                MenuResult::Press press) {
  const bool large =
      found_->kind == Kind::kUnit || found_->kind == Kind::kMath ||
      found_->kind == Kind::kTime || found_->kind == Kind::kPhone;
  results_.push_back({caption, found_->text, true, large, press});
}

void SelectionMenuObserver::Open(const GURL& url) {
  const bool web = url.SchemeIsHTTPOrHTTPS();
  proxy_->GetWebContents()->OpenURL(
      content::OpenURLParams(url, content::Referrer(),
                             web ? WindowOpenDisposition::kNewForegroundTab
                                 : WindowOpenDisposition::kCurrentTab,
                             ui::PAGE_TRANSITION_LINK,
                             /*is_renderer_initiated=*/false),
      /*navigation_handle_callback=*/{});
}

void SelectionMenuObserver::OnMenuClosed() {
  rates_ = {};
  for (Renderer& renderer : renderers_) {
    renderer.Reset();
  }
}

}  // namespace vela
