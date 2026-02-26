import { mockUsers } from '../mocks/mockData';

class AuthService {
  async getDeviceId() {
    let deviceId = localStorage.getItem('deviceId');
    if (!deviceId) {
      deviceId = 'demo-device-' + Math.random().toString(36).substr(2, 9);
      localStorage.setItem('deviceId', deviceId);
    }
    return deviceId;
  }

  async login(email, password) {
    // Demo mode: check against mock users
    const user = mockUsers.find(u => u.email === email && password === 'password');
    
    if (user) {
      const data = {
        message: 'success',
        token: 'demo-token-' + Math.random().toString(36).substr(2),
        expiresAt: Math.floor(Date.now() / 1000) + 3600,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.role
        }
      };
      
      localStorage.setItem('token', data.token);
      localStorage.setItem('expiresAt', data.expiresAt);
      localStorage.setItem('user', JSON.stringify(data.user));
      localStorage.setItem('newLogin', 'true');
      this.setAutoLogout();
      return data;
    } else {
      throw new Error('Invalid credentials. Use admin@demo.com / password');
    }
  }

  async verifyCode(userId, code) {
    // Skip verification in demo
    return { message: 'success' };
  }

  async verify2FA(userId, code) {
    // Skip 2FA in demo
    return { message: 'success' };
  }

  async refresh() {
    const user = this.getCurrentUser();
    if (user) {
       return {
         token: 'demo-token-refreshed',
         expiresAt: Math.floor(Date.now() / 1000) + 3600,
         user
       };
    }
    throw new Error('Refresh failed');
  }

  async googleSignIn() {
    throw new Error('Demo Version: No google Sign-On');
  }

  async logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('expiresAt');
    localStorage.setItem('newLogin', 'false');
  }

  getCurrentUser() {
    const user = localStorage.getItem('user');
    return user ? JSON.parse(user) : null;
  }

  isAuthenticated() {
    const token = localStorage.getItem('token');
    const user = this.getCurrentUser();
    if (this.isTokenExpired()) {
      this.logout();
      return false;
    }
    return !!token && !!user;
  }

  hasRole(roles) {
    const user = this.getCurrentUser();
    return user && roles.includes(user.role);
  }

  isTokenExpired() {
    const expiresAt = localStorage.getItem('expiresAt');
    if (!expiresAt) return true;
    return parseInt(expiresAt, 10) < Date.now() / 1000;
  }

  setAutoLogout() {
    const expiresAt = localStorage.getItem('expiresAt');
    if (expiresAt) {
      const exp = parseInt(expiresAt, 10);
      const now = Date.now() / 1000;
      const timeLeft = (exp - now) * 1000;
      if (timeLeft > 0) {
        setTimeout(() => {
          this.logout();
        }, timeLeft);
      }
    }
  }

  async init() {
    await this.getDeviceId(); // Ensure deviceId is generated
    if (this.isTokenExpired()) {
      if (localStorage.getItem('deviceId')) { // Check if we have deviceId instead of refreshToken
        await this.refresh().catch(() => this.logout());
      } else {
        this.logout();
      }
    } else {
      this.setAutoLogout();
    }
  }
}

export const authService = new AuthService();
