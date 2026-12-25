import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const token = (subject, seconds) =>
  [
    { alg: "none" },
    { sub: subject, exp: Math.floor(Date.now() / 1000) + seconds }
  ]
    .map(part => Buffer.from(JSON.stringify(part)).toString("base64url"))
    .concat("signature")
    .join(".");

/**
 * 模擬 SkyLab 後端的桌面端 API，供背景服務的測試使用。
 * onPeer(publicKey | null)：核准或撤銷 WireGuard 授權時通知，端對端測試用它設定 Gateway。
 */
export const startMockBackend = async ({
  port = 0,
  lease,
  onPeer = () => {}
}) => {
  const state = {
    approved: false,
    denied: false,
    refreshTokens: new Set(),
    leases: new Set(),
    calls: [],
    lease,
    resources: [
      {
        vmid: 101,
        request_id: "request-101",
        name: "linux-lab",
        type: "qemu",
        status: "running",
        ip_address: "10.10.0.5",
        can_control: true
      },
      {
        vmid: 102,
        request_id: "request-102",
        name: "容器",
        type: "lxc",
        status: "running",
        ip_address: "10.10.0.5",
        can_control: true
      }
    ],
    sessions: []
  };
  const issue = () => {
    const refresh_token = randomUUID();
    state.refreshTokens.add(refresh_token);
    return { access_token: token("student", 86400), refresh_token };
  };
  const routes = {
    "POST /desktop-client/auth/device-code": () => ({
      device_code: `code-${randomUUID()}`,
      expires_in: 300
    }),
    "GET /desktop-client/auth/poll": () =>
      state.denied
        ? { status: "denied" }
        : state.approved
          ? { status: "approved", ...issue() }
          : { status: "pending" },
    "POST /login/refresh-token": body =>
      state.refreshTokens.delete(body.refresh_token) ? issue() : [401, {}],
    "POST /login/logout": () => ({}),
    "GET /resources/my": () => state.resources,
    "GET /resources/my/session-status": () => state.sessions,
    "GET /quick-practice/sessions/my": () => [],
    "POST /desktop-client/wireguard/connect": async body => {
      state.leases.add(body.device_id);
      await onPeer(body.public_key);
      return state.lease;
    },
    "POST /desktop-client/wireguard/refresh": body =>
      state.leases.has(body.device_id) ? state.lease : [409, {}],
    "POST /desktop-client/wireguard/disconnect": async body => {
      state.leases.delete(body.device_id);
      await onPeer(null);
      return {};
    }
  };
  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, "http://localhost");
    const name = `${req.method} ${pathname.replace("/api/v1", "")}`;
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {};
    state.calls.push(name);
    const vmid = Number(name.match(/^GET \/resources\/(\d+)$/)?.[1]);
    const extend = Number(
      name.match(/^POST \/resources\/(\d+)\/extend-session$/)?.[1]
    );
    const result = vmid
      ? (state.resources.find(item => item.vmid === vmid) ?? [404, {}])
      : extend
        ? {
            vmid: extend,
            auto_stop_at: new Date(Date.now() + 3600_000).toISOString(),
            extended_minutes: 60
          }
        : routes[name]
          ? await routes[name](body)
          : [404, {}];
    const [status, data] =
      Array.isArray(result) && typeof result[0] === "number"
        ? result
        : [200, result];
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  });
  await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));
  return {
    state,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    }
  };
};
