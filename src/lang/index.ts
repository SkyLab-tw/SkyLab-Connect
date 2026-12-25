import { isWeb } from "@/utils/runtime";
import { createI18n } from "vue-i18n";
import enUS from "./en-US";
import ja from "./ja";
import zhTW from "./zh-TW";

const messages = {
  "zh-TW": zhTW,
  "en-US": enUS,
  ja
};

const i18n = createI18n({
  locale: "zh-TW",
  fallbackLocale: "en-US",
  legacy: false,
  messages
});

// 少數說明在 Linux 網頁介面要換一種講法（按鈕、權限與自動重連的行為不同）
if (isWeb) {
  for (const [locale, message] of Object.entries(messages)) {
    i18n.global.mergeLocaleMessage(locale, message.web);
  }
}

export default i18n;
