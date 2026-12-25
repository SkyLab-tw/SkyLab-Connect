const { app, BrowserWindow, session } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const testDir = process.env.SKYLAB_WEB_TEST_DIR;
const PORT = 33451;
const ORIGIN = `http://127.0.0.1:${PORT}`;
app.setPath("userData", path.join(testDir, "browser"));
app.disableHardwareAcceleration();
app.on("window-all-closed", () => {});

const until = async (check, description, timeout = 12_000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out: ${description}`);
};

const main = async () => {
  const { startMockBackend } = await import(
    pathToFileURL(path.join(testDir, "mock-backend.mjs"))
  );
  const {
    HttpApi,
    IpcDispatcher,
    Keeper,
    Sessions,
    BeanFactory,
    registerBeans
  } = require(path.join(testDir, "service.cjs"));
  fs.mkdirSync(process.env.STATE_DIRECTORY, { recursive: true });
  const backend = await startMockBackend({
    lease: {
      interface_name: "SkyLab",
      interface_address: "10.250.0.2/32",
      gateway_public_key: Buffer.alloc(32, 1).toString("base64"),
      endpoint: "192.0.2.2:51820",
      allowed_ips: ["10.10.0.0/16"],
      persistent_keepalive: 25,
      expires_in: 28800,
      connections: ["ssh", "rdp"].map(service => ({
        vmid: 101,
        name: "linux-lab",
        service,
        host: "10.10.0.5",
        port: service === "ssh" ? 22 : 3389
      }))
    }
  });

  registerBeans();
  const tunnel = BeanFactory.getBean("wireGuardTunnelService");
  let interfaceUp = false;
  Object.assign(tunnel._linux, {
    ensureInstalled: async () => {},
    isUp: () => interfaceUp,
    up: async () => void (interfaceUp = true),
    down: async () => void (interfaceUp = false),
    latestHandshake: async () => `key ${Math.floor(Date.now() / 1000)}`
  });
  BeanFactory.getBean("systemService").checkRdpAvailability = async () => {};
  BeanFactory.getBean("updateService").check = async () => ({
    currentVersion: "0.0.1",
    latestVersion: "9.9.9",
    updateAvailable: true,
    downloadUrl: ""
  });
  const sessions = new Sessions();
  const keeper = new Keeper(tunnel, BeanFactory.getBean("settingsService"));
  const start = async () => {
    const api = new HttpApi(
      () => dispatcher,
      sessions,
      path.join(testDir, "web")
    );
    broadcast = (channel, payload) => api.broadcast(channel, payload);
    await api.listenWeb(PORT);
    return api;
  };
  let broadcast = () => {};
  const dispatcher = new IpcDispatcher(keeper, (channel, payload) =>
    broadcast(channel, payload)
  );
  await start();

  const popups = [];
  const problems = [];
  const open = async url => {
    const win = new BrowserWindow({
      width: 1100,
      height: 760,
      show: false,
      webPreferences: { backgroundThrottling: false }
    });
    win.webContents.setWindowOpenHandler(() => ({
      action: "allow",
      overrideBrowserWindowOptions: { show: false }
    }));
    win.webContents.on("did-create-window", popup => popups.push(popup));
    win.webContents.on("console-message", ({ level, message }) => {
      if (level === "error" && !/Failed to load resource/.test(message))
        problems.push(message);
    });
    await win.loadURL(url);
    return win;
  };
  const evaluate = (win, code) => win.webContents.executeJavaScript(code, true);
  const text = win => evaluate(win, "document.body.innerText");
  const sees = (win, words, timeout) =>
    until(
      async () => (await text(win)).includes(words),
      `text "${words}"`,
      timeout
    );
  const click = (win, words) =>
    until(
      () =>
        evaluate(
          win,
          `(()=>{const b=[...document.querySelectorAll('button,a')].find(b=>!b.disabled&&b.innerText.trim().endsWith(${JSON.stringify(words)}));if(b)b.click();return !!b})()`
        ),
      `button "${words}"`
    );
  const fill = (win, selector, value) =>
    until(
      () =>
        evaluate(
          win,
          `(()=>{const i=document.querySelector(${JSON.stringify(selector)});if(!i)return false;i.value=${JSON.stringify(value)};i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`
        ),
      `input ${selector}`
    );
  const shot = async (win, name) => {
    if (!process.env.SKYLAB_WEB_SHOTS) return;
    // 隱藏視窗只在擷取時重畫，多擷取幾次讓動畫跑完
    for (let i = 0; i < 8; i++) {
      await win.webContents.capturePage();
      await new Promise(resolve => setTimeout(resolve, 60));
    }
    const image = await win.webContents.capturePage();
    fs.writeFileSync(
      path.join(process.env.SKYLAB_WEB_SHOTS, `${name}.png`),
      image.toPNG()
    );
  };

  // 沒有登入連結時只有說明頁
  const stranger = await open(ORIGIN);
  assert.match(await text(stranger), /skylab web/);
  assert.equal(
    await evaluate(stranger, "typeof window.electronIpcRenderer"),
    "undefined"
  );
  await shot(stranger, "signed-out");
  stranger.destroy();

  // 第一次使用：填平台網址 → 登入 → 自動連線
  const link = () =>
    `${ORIGIN}/auth?token=${sessions.createLoginToken("me@host.example:2222")}`;
  const first = await open(link());
  assert.equal(first.webContents.getURL().replace(/#.*/, ""), `${ORIGIN}/`);
  await fill(first, ".backend-setup input", backend.url);
  await click(first, "繼續");
  await click(first, "開始連線");
  const popup = await until(() => popups[0], "sign-in tab");
  await until(
    () =>
      popup.webContents
        .getURL()
        .startsWith(`${backend.url}/login?device_code=`),
    "sign-in page"
  );
  await sees(first, "沒有自動開啟？開啟登入頁");
  await shot(first, "signing-in");

  // 另一個分頁看到同一個登入流程，核准後兩邊同時連上
  const second = await open(`${ORIGIN}/`);
  await sees(second, "等待登入驗證");
  backend.state.approved = true;
  for (const win of [first, second]) {
    await sees(win, "已安全連線");
    await sees(win, "linux-lab");
  }
  await shot(first, "connected");

  // SSH：先問帳號，再給可以直接貼上的指令
  await click(first, "SSH 連線");
  await fill(first, ".ssh-login input", "student");
  await evaluate(
    first,
    "document.querySelector('.ssh-login').closest('.el-dialog').querySelector('.sl-btn-primary').click()"
  );
  await sees(first, "skylab ssh 101 -l student");
  const commands = () =>
    evaluate(
      first,
      "[...document.querySelectorAll('.command-line code')].map(c=>c.innerText)"
    );
  assert.match(
    (await commands())[0],
    /^ssh -J me@host\.example:2222 -o StrictHostKeyChecking=accept-new -o HostKeyAlias=skylab-[a-f0-9]{64} -o CheckHostIP=no -p 22 student@10\.10\.0\.5$/
  );
  await shot(first, "ssh-command");
  await click(first, "關閉");
  await click(first, "RDP 連線");
  await sees(first, "localhost:13389");
  assert.deepEqual(await commands(), [
    "ssh -N -L 13389:10.10.0.5:3389 -p 2222 me@host.example",
    "skylab rdp 101"
  ]);
  await shot(first, "rdp-command");
  await click(first, "關閉");

  // 設定在分頁之間同步
  await evaluate(second, "location.hash='#/config'");
  await sees(second, "開機自動連線");
  await sees(second, "install.sh | sudo sh");
  await shot(second, "settings");
  await click(second, "English");
  await sees(first, "Disconnect");
  await click(second, "Traditional Chinese");
  await sees(first, "中斷連線");

  // 下載記錄檔
  await evaluate(second, "location.hash='#/about'");
  const downloading = new Promise(resolve =>
    session.defaultSession.once("will-download", (event, item) => {
      event.preventDefault();
      resolve(item.getFilename());
    })
  );
  await click(second, "下載記錄檔");
  assert.equal(await downloading, "skylab-connect.log");

  // 在一邊中斷，另一邊立刻知道；其他前端（CLI）重連也一樣
  await click(first, "中斷連線");
  await until(() => !interfaceUp, "interface removed");
  await sees(first, "連線到 SkyLab");
  assert.equal(keeper.wanted, false);
  await dispatcher.dispatch("tunnel/start", undefined);
  await sees(first, "已安全連線");

  // 背景服務或 SSH 轉發斷掉：顯示原因，恢復後自己接回來
  const server = process
    ._getActiveHandles()
    .find(
      handle => handle.address?.()?.port === PORT && handle.closeAllConnections
    );
  server.close();
  server.closeAllConnections();
  await sees(first, "連不到 SkyLab Connect 背景服務");
  await shot(first, "offline");
  await start();
  await sees(first, "已安全連線");

  // 登出所有瀏覽器後，開著的分頁回到說明頁
  sessions.clear();
  await evaluate(first, "window.electronIpcRenderer.send('tunnel/getStatus')");
  await until(
    async () => /skylab web/.test(await text(first).catch(() => "")),
    "signed-out page"
  );

  assert.deepEqual(problems, []);
  console.log(
    "Web interface: sign-in, commands, sync, recovery and sign-out passed."
  );
  app.exit(0);
};
app
  .whenReady()
  .then(main)
  .catch(error => {
    console.error(error);
    app.exit(1);
  });
