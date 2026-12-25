export default {
  workspace: {
    navigation: "Main navigation",
    connectionInfo: "Connection details",
    openWeb: "Open web platform",
    waitingGateway: "Waiting for server",
    waitingGatewayHint:
      "The tunnel has started, but the server hasn't responded yet. If it still doesn't respond, check your network or contact an administrator.",
    tunnelActive: "Tunnel active",
    tunnelActiveHint:
      "The server's last response time isn't available. Checking that your machines are reachable instead.",
    protocol: "Protocol",
    interface: "Interface",
    handshake: "Last server response",
    noHandshake: "No response yet",
    handshakeUnavailable: "Unavailable",
    close: "Close",
    details: "Machine details",
    detailsFor: "Details for {name}",
    owner: "Owner",
    startsAt: "Starts at",
    access: "Access",
    window_ended: "Access period ended",
    window_not_started: "Access period has not started",
    readOnly: "View only",
    connectFirst: "Connect to SkyLab first",
    disconnecting: "Disconnecting",
    connected: "Securely connected",
    all: "All",
    course: "Courses",
    practice: "Quick practice",
    personal: "Personal",
    filter: "Resource category",
    search: "Search machine or IP",
    grid: "Card view",
    list: "List view",
    toggleTheme: "Toggle color theme",
    machineCount: "{count} machines",
    noMatches: "No machines match",
    view: "View",
    clearFilters: "Clear filters",
    resourceError: "Couldn't update resources",
    serverUnreachable: "Server temporarily unreachable",
    serverUnreachableHint:
      "Retrying automatically in the background. This notice disappears once the connection is back.",
    appearance: "Appearance",
    dark: "Dark",
    light: "Light",
    system: "System",
    unnamedCourse: "Untitled course"
  },
  update: {
    commandHint:
      "Run this command on the host to update. The secure connection drops briefly and then comes back on its own:",
    settingsTitle: "Software update",
    currentVersion: "Current version",
    available: "Update available",
    availableVersion: "Version {version} is available",
    upToDate: "You're up to date",
    check: "Check for updates",
    checkError: "Could not check for updates. Try again later.",
    install: "Download and install",
    confirmMessage:
      "The app will download and verify the installer, then open it and disconnect the current session. Continue?",
    downloading: "Downloading update",
    verifying: "Verifying installer",
    launching: "Opening installer",
    title: "Update available",
    later: "Remind me later"
  },
  router: {
    config: {
      title: "Settings"
    },
    about: {
      title: "About"
    }
  },
  common: {
    cancel: "Cancel",
    save: "Save",
    refresh: "Refresh",
    loading: "Loading…",
    on: "On",
    off: "Off"
  },
  unsavedGuard: {
    title: "Unsaved changes",
    message: "This page has unsaved changes. They will be lost if you leave.",
    leave: "Discard and leave"
  },
  sessionWarning: {
    autoStopTitle: "VM will auto-stop soon",
    autoStopBody:
      "VM #{vmid} will be powered off in about {minutes} minutes. Keep it running?",
    expiryTitle: "Resource expiring soon",
    expiryBody:
      "VM #{vmid} will expire and be deactivated in about {hours} hours. Please back up your data; contact an admin if you need to extend the lease.",
    extend: "Extend session",
    later: "Remind me later",
    gotIt: "Got it",
    doNotShow: "Don't show this again"
  },
  login: {
    cancelButton: "Cancel sign-in",
    success: "Signed in",
    failure: "Sign-in failed: {error}"
  },
  command: {
    copy: "Copy command",
    copied: "Copied"
  },
  home: {
    remote: {
      sshTitle: "SSH connection",
      rdpTitle: "RDP remote desktop",
      yourComputer: "On your computer",
      thisHost: "On the host running SkyLab Connect",
      rdpForward:
        "Keep the command running, then connect remote desktop to localhost:{port}.",
      rdpDirect:
        "If the host has a desktop, you can also connect remote desktop directly to {target}.",
      addressHint:
        "If the host address in the command is not the one you normally use to sign in (for example a cloud host's private IP), replace it with your usual address."
    },
    sshLogin: {
      title: "SSH login username",
      description:
        "Enter the login username for this virtual machine (the username you set when requesting it). After you connect, enter the password in the terminal.",
      label: "Username",
      placeholder: "e.g. student",
      invalid:
        "Use letters, digits, underscores or hyphens, starting with a letter or underscore, up to 32 characters.",
      confirm: "Connect"
    },
    rdpHelp: {
      title: "Remote desktop is unavailable",
      linux:
        "If remote desktop is not configured on this Linux machine, connect over SSH to install and enable xrdp yourself. A machine without a desktop environment also needs one, such as Xfce.",
      windows:
        "On Windows, enable Remote Desktop in the machine's settings. xrdp is not needed.",
      retry:
        "If remote desktop is already configured, check the service and firewall. When ready, select RDP Connect again."
    },
    status: {
      leaseRefreshFailed:
        "Session renewal failed and will retry automatically. Reconnect if the session expires.",
      running: "Connected",
      stopped: "Disconnected",
      error: "Connection error"
    },
    button: {
      stop: "Disconnect"
    },
    connect: {
      title: "Connect to SkyLab",
      description:
        "Create a secure connection, then view and access your virtual machines directly.",
      button: "Connect",
      connecting: "Creating secure connection",
      authenticating: "Waiting for sign-in",
      authHint: "Complete sign-in in your browser · Connects automatically",
      openLogin: "Didn't open? Go to the sign-in page"
    },
    backendSetup: {
      title: "Connect to your school's SkyLab",
      description:
        "Enter the address of your school's SkyLab platform, the one you sign in to in the browser. You can change it later in Settings.",
      button: "Continue",
      invalid:
        "This address is not valid. Enter the https address of your school's SkyLab platform, for example school.skylab-tw.com."
    },
    machines: {
      unavailable: "No connection",
      noTargets:
        "The secure connection is active, but no SSH or RDP targets are available. Check that a machine is running and has a reachable IP. If the problem persists, ask an administrator to check the VPN subnet."
    },
    empty: {
      notLoggedIn: "Not signed in. Please sign in to SkyLab first."
    },
    tunnels: {
      connectSsh: "SSH Connect",
      connectRdp: "RDP Connect"
    }
  },
  resources: {
    webTitle: "My Resources",
    course: {
      runningCount: "{running}/{total} running"
    },
    personal: {
      title: "Personal resources"
    },
    status: {
      running: "Running",
      stopped: "Stopped",
      paused: "Paused",
      scheduled: "Scheduled",
      provisioning: "Provisioning",
      starting: "Starting",
      deleting: "Deleting",
      failed: "Failed",
      deleted: "Deleted",
      unknown: "Unknown"
    },
    table: {
      name: "Name",
      vmid: "VMID",
      status: "Status",
      node: "Node",
      ip: "Private IP",
      environment: "Env",
      expiry: "Expires"
    },
    empty: "No virtual machines assigned. Please request one on SkyLab web."
  },
  config: {
    applying: "Applying settings…",
    general: "General",
    server: "Server",
    discard: "Restore",
    saveFailed: "Could not save: {error}",
    title: "Settings",
    language: {
      label: "Language",
      zhTW: "Traditional Chinese",
      enUS: "English",
      ja: "Japanese"
    },
    autoStart: {
      label: "Launch at startup",
      tips: "Start SkyLab Connect hidden when the OS boots."
    },
    backend: {
      label: "School platform URL",
      tips: "The address of your school's SkyLab platform, the same one you sign in to in the browser. You can paste a full URL; only the domain is kept.",
      placeholder: "e.g. school.skylab-tw.com",
      logoutNotice:
        "Saving signs you out and disconnects first, then you sign in to the new server.",
      confirmTitle: "Change the school platform URL?",
      confirmMessage:
        "SkyLab Connect will sign out and close the current secure connection before switching servers. You will need to sign in again.",
      confirmButton: "Sign out and change",
      error: {
        required: "Enter the school platform URL.",
        invalid: "This URL is not valid, e.g. school.skylab-tw.com.",
        insecure:
          "Use https:// (http://localhost is allowed for local testing).",
        credentials: "The URL must not include a user name or password."
      }
    },
    account: {
      label: "Account",
      loggedIn: "Signed in",
      notLoggedIn: "Not signed in",
      logout: "Sign out",
      loginHint:
        "Click Connect on My Resources to sign in to SkyLab in your browser."
    },
    saveSuccess: "Saved"
  },
  about: {
    licenseTitle: "License & source code",
    name: "SkyLab Connect",
    description: "Securely reach your SkyLab virtual machines over WireGuard.",
    features: {
      oneClick: "One-click connect",
      bundled: "WireGuard encrypted tunnel",
      secure: "Authorized VMs only"
    },
    version: "Version",
    openDataDir: "Open data directory",
    license: "License",
    licenseName: "GNU Affero General Public License v3.0",
    licenseHint:
      "SkyLab is open source. If you modify it and offer it to others over a network you must publish your changes; commercial licensing is available.",
    repository: "Source code",
    thirdPartyNotices: "Third-party notices",
    components: {
      title: "Open-source components",
      hint: "The {count} packages this application depends on directly, generated from package.json at build time.",
      package: "Package",
      version: "Version",
      license: "License"
    }
  },
  errors: {
    /* 主程序錯誤碼的說明（electron/core/BusinessError.ts）；support 是共用的回報方式 */
    support:
      "If this keeps happening, go to About, select “Open data directory”, and send the files in the logs folder to your administrator.",
    B1000: "Something went wrong. @:errors.support",
    B1001: "Your sign-in has expired. Please sign in again.",
    B1002: "Sign-in wasn't completed in time. Select “Connect” to try again.",
    B1005:
      "The server couldn't handle the request right now. Try again later, and contact your administrator if it keeps happening.",
    B1006:
      "The WireGuard component needed to connect wasn't found. Reinstall SkyLab Connect.",
    B1007:
      "The connection key on this computer couldn't be read. @:errors.support",
    B1008:
      "The secure connection couldn't be created. Try again. @:errors.support",
    B1009:
      "The WireGuard component needed to connect couldn't be installed. Try again. @:errors.support",
    B1010:
      "The update couldn't be downloaded or installed. Try again later, or download the latest installer from the SkyLab website.",
    B1011:
      "Administrator permission is needed to change the secure connection. Try again and choose “Yes” when Windows asks for permission.",
    B1012:
      "Windows didn't finish setting up the secure connection. Try again. @:errors.support",
    B1013:
      "The secure connection's authorization has expired. Select “Connect” to reconnect.",
    B1014:
      "A secure connection from an earlier session is still active. Select “Connect” to set it up again.",
    B1015:
      "The server's network settings changed. Select “Connect” to apply them.",
    B1016:
      "The secure connection couldn't be disconnected. Try again. @:errors.support",
    B1017:
      "Can't reach the SkyLab server. Check your network connection, or check the school platform URL in Settings.",
    B1018: "Couldn't open it. Try again. @:errors.support",
    B1019:
      "The machine refused the RDP connection. Its remote desktop service may not be enabled.",
    B1020:
      "Couldn't reach the machine's RDP port. First check that the machine is running and the secure connection is working.",
    B1021:
      "The school platform URL isn't set yet. Enter the address of your school's SkyLab platform first.",
    B1022:
      'No remote desktop app found. Install Microsoft\'s free "Windows App" (formerly Microsoft Remote Desktop) from the Mac App Store first.',
    B1023: "Enter a valid SSH login username, then connect again.",
    B1024:
      "Cannot reach the SkyLab Connect background service. Retrying automatically. If you opened this page remotely, check that the SSH forwarding command is still running.",
    B1025:
      "The machine network overlaps a network this host already uses. The connection was not started so the host stays reachable. Contact your administrator."
  },
  /* Linux 網頁介面覆寫上面同名的文案（src/lang/index.ts） */
  web: {
    home: {
      status: {
        leaseRefreshFailed:
          "Session renewal failed and will retry in the background."
      }
    },
    config: {
      autoStart: {
        label: "Connect at startup",
        tips: "Restore the secure connection when this host starts, without anyone signing in."
      }
    },
    about: { openDataDir: "Download logs" },
    errors: {
      support:
        'If this keeps happening, open "About", choose "Download logs" and send the file to your administrator.',
      B1006:
        "The ip or wg command is missing on the host. Install iproute2 and wireguard-tools.",
      B1010: "Run the install command on the host to update.",
      B1013:
        "The secure connection's authorization expired. Reconnecting automatically.",
      B1015:
        "The server's network settings changed. Reapplying them automatically."
    }
  }
};
