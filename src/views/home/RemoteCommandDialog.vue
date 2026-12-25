<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import AppDialog from "@/components/AppDialog.vue";
import CommandLine from "@/components/CommandLine.vue";
import MIcon from "@/components/MIcon.vue";
import SshJumpUtils from "../../../electron/utils/SshJumpUtils";

/* 網頁介面不能替使用者開終端機或遠端桌面，改顯示可直接複製的指令 */
const props = defineProps<{
  launch: SkyLabSshLaunch | SkyLabRdpLaunch | null;
}>();
const open = defineModel<boolean>({ required: true });
const { t } = useI18n();

const RDP_LOCAL_PORT = 13389;
const isRdp = computed(() => props.launch?.service === "rdp");
/** 在使用者電腦上執行；不知道這台主機的 SSH 位址時沒有 */
const remoteCommand = computed(() => {
  const { launch } = props;
  if (!launch?.jump) return "";
  return launch.service === "ssh"
    ? SshJumpUtils.login(launch.jump, launch.args)
    : SshJumpUtils.forward(
        launch.jump,
        `${RDP_LOCAL_PORT}:${launch.host}:${launch.port}`
      );
});
/** 在安裝 SkyLab Connect 的主機上執行 */
const hostCommand = computed(() => {
  const { launch } = props;
  if (!launch) return "";
  return launch.service === "ssh"
    ? `skylab ssh ${launch.vmid} -l ${launch.user}`
    : `skylab rdp ${launch.vmid}`;
});
</script>

<template>
  <AppDialog
    v-model="open"
    :title="t(isRdp ? 'home.remote.rdpTitle' : 'home.remote.sshTitle')"
    width="600px"
  >
    <template #icon>
      <MIcon :name="isRdp ? 'desktop_windows' : 'terminal'" :size="20" />
    </template>
    <div class="remote-command">
      <section v-if="remoteCommand">
        <h3>{{ t("home.remote.yourComputer") }}</h3>
        <CommandLine :command="remoteCommand" />
        <p v-if="isRdp">
          {{ t("home.remote.rdpForward", { port: RDP_LOCAL_PORT }) }}
        </p>
        <p>{{ t("home.remote.addressHint") }}</p>
      </section>
      <section>
        <h3>{{ t("home.remote.thisHost") }}</h3>
        <CommandLine :command="hostCommand" />
        <p v-if="isRdp && launch?.service === 'rdp'">
          {{
            t("home.remote.rdpDirect", {
              target: `${launch.host}:${launch.port}`
            })
          }}
        </p>
      </section>
    </div>
    <template #footer>
      <button type="button" class="sl-btn-primary" @click="open = false">
        {{ t("workspace.close") }}
      </button>
    </template>
  </AppDialog>
</template>

<style scoped lang="scss">
.remote-command {
  display: grid;
  gap: $spacing-24;
  line-height: $line-height-base;

  section {
    display: grid;
    gap: $spacing-8;
  }

  h3 {
    color: var(--color-text-primary);
    font-size: $font-size-14;
    font-weight: $font-weight-500;
  }

  p {
    color: var(--color-text-secondary);
    font-size: $font-size-12;
  }
}
</style>
