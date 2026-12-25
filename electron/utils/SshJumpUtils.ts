/**
 * 經由 SSH 登入位址（user@host[:port]，IPv6 用中括號）連到內網機器的指令。
 * CLI 與網頁共用；純函式、不碰 Node／Electron API，渲染程序也能直接 import。
 */
class SshJumpUtils {
  /** 在使用者電腦執行、經這台主機登入機器的指令 */
  public static login(jump: string, sshArgs: string[]): string {
    return ["ssh", "-J", jump, ...sshArgs].join(" ");
  }

  /** 把使用者電腦的連接埠轉發到這台主機看得到的位址 */
  public static forward(jump: string, forward: string): string {
    const [, target, port] = jump.match(/^(.+?@(?:\[.+\]|[^:]+))(?::(\d+))?$/)!;
    // ssh 的目的地不接受中括號，只有 -J 才需要
    const destination = target.replace(/[[\]]/g, "");
    return `ssh -N -L ${forward}${port ? ` -p ${port}` : ""} ${destination}`;
  }
}

export default SshJumpUtils;
