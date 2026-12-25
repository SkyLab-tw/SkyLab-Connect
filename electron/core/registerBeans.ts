import AuthController from "../controller/AuthController";
import LogController from "../controller/LogController";
import ResourceController from "../controller/ResourceController";
import SettingsController from "../controller/SettingsController";
import SystemController from "../controller/SystemController";
import TunnelController from "../controller/TunnelController";
import UpdateController from "../controller/UpdateController";
import SettingsRepository from "../repository/SettingsRepository";
import AuthService from "../service/AuthService";
import SkyLabService from "../service/SkyLabService";
import LogService from "../service/LogService";
import SettingsService from "../service/SettingsService";
import SystemService from "../service/SystemService";
import WireGuardTunnelService from "../service/WireGuardTunnelService";
import UpdateService from "../service/UpdateService";
import BeanFactory from "./BeanFactory";

/** 桌面版主程序與 Linux 背景服務共用的物件註冊：新增功能只要在這裡接一次，兩邊都有 */
const registerBeans = (): void => {
  BeanFactory.setBean("settingsRepository", new SettingsRepository());
  BeanFactory.setBean(
    "settingsService",
    new SettingsService(BeanFactory.getBean("settingsRepository"))
  );
  BeanFactory.setBean("systemService", new SystemService());
  BeanFactory.setBean("updateService", new UpdateService());
  BeanFactory.setBean(
    "SkyLabService",
    new SkyLabService(BeanFactory.getBean("settingsService"))
  );
  BeanFactory.setBean("wireGuardTunnelService", new WireGuardTunnelService());
  BeanFactory.setBean(
    "authService",
    new AuthService(
      BeanFactory.getBean("SkyLabService"),
      BeanFactory.getBean("settingsService"),
      BeanFactory.getBean("wireGuardTunnelService")
    )
  );
  BeanFactory.setBean(
    "logService",
    new LogService(BeanFactory.getBean("systemService"))
  );
  BeanFactory.setBean(
    "authController",
    new AuthController(BeanFactory.getBean("authService"))
  );
  BeanFactory.setBean(
    "resourceController",
    new ResourceController(BeanFactory.getBean("SkyLabService"))
  );
  BeanFactory.setBean(
    "tunnelController",
    new TunnelController(BeanFactory.getBean("wireGuardTunnelService"))
  );
  BeanFactory.setBean(
    "settingsController",
    new SettingsController(BeanFactory.getBean("settingsService"))
  );
  BeanFactory.setBean(
    "logController",
    new LogController(BeanFactory.getBean("logService"))
  );
  BeanFactory.setBean("systemController", new SystemController());
  BeanFactory.setBean(
    "updateController",
    new UpdateController(BeanFactory.getBean("updateService"))
  );
};

export default registerBeans;
