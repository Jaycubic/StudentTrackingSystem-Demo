import { mockRoles } from '../mocks/mockData';

class SettingsService {
  async getAllRolesWith2FA() {
    return mockRoles.map(role => ({ ...role, is2FAEnabled: true }));
  }

  async updateSettingForRole(roleId, settingKey, settingValue) {
    return { success: true, message: 'Setting updated (Demo Mode)' };
  }
}

export const settingsService = new SettingsService();
