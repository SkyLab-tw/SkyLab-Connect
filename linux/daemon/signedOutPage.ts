import type { IncomingHttpHeaders } from "http";

const TEXT = {
  zh: {
    title: "請從終端機開啟",
    body: "在安裝 SkyLab Connect 的主機上執行下面的指令，再開啟它顯示的連結：",
    expired: "這個連結已經用過或過期。"
  },
  ja: {
    title: "ターミナルから開いてください",
    body: "SkyLab Connect をインストールしたホストで次のコマンドを実行し、表示されたリンクを開いてください：",
    expired: "このリンクは使用済みか、期限切れです。"
  },
  en: {
    title: "Open this page from the terminal",
    body: "Run this command on the host where SkyLab Connect is installed, then open the link it prints:",
    expired: "This link has already been used or has expired."
  }
};

/** 沒有登入 cookie 時的說明頁；內容固定，不帶任何請求資料 */
export const signedOutPage = (
  headers: IncomingHttpHeaders,
  expiredLink = false
): string => {
  const locale = String(headers["accept-language"] ?? "").toLowerCase();
  const lang = locale.startsWith("zh")
    ? "zh"
    : locale.startsWith("ja")
      ? "ja"
      : "en";
  const text = TEXT[lang];
  return `<!doctype html>
<html lang="${lang === "zh" ? "zh-Hant" : lang}">
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>SkyLab Connect</title>
<style>
  :root { color-scheme: light dark; }
  body { display: grid; min-height: 100vh; margin: 0; place-items: center; font: 16px/1.65 system-ui, "Noto Sans TC", sans-serif; }
  main { max-width: 460px; padding: 24px; }
  h1 { font-size: 22px; }
  code { display: block; padding: 12px 16px; border-radius: 8px; background: rgba(127, 127, 127, .18); font-size: 15px; }
</style>
<main>
  <h1>${text.title}</h1>
  ${expiredLink ? `<p>${text.expired}</p>` : ""}
  <p>${text.body}</p>
  <code>skylab web</code>
</main>
</html>`;
};
