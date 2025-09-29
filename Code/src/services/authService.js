// services/authService.js
import { load } from '@fingerprintjs/fingerprintjs';

class AuthService {
  async getDeviceId() {
    let deviceId = localStorage.getItem('deviceId');
    if (!deviceId) {
      const fp = await load();
      const result = await fp.get();
      deviceId = result.visitorId;
      localStorage.setItem('deviceId', deviceId);
    }
    return deviceId;
  }

  async login(email, password) {
    try {
      const deviceId = await this.getDeviceId();
      const response = await fetch('https://studenttracking.in:5173/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, deviceId }),
        credentials: 'include',
      });

      const data = await response.json();
      console.log('Server response:', data);

      if (response.ok) {
        if (data.message === 'verify' || data.message === 'redirect') {
          return data;
        } else if (data.message === 'success') {
          localStorage.setItem('token', data.token);
          localStorage.setItem('expiresAt', data.expiresAt);
          localStorage.setItem('user', JSON.stringify(data.user));
          localStorage.setItem('newLogin', 'true');
          this.setAutoLogout();
          return data;
        } else {
          throw new Error('Login failed: No token received');
        }
      } else {
        throw new Error(data.message || 'Login failed');
      }
    } catch (error) {
      if (error.message === 'Failed to fetch') {
        throw new Error('Network error, please check your connection');
      } else {
        throw error;
      }
    }
  }

  async verifyCode(userId, code) {
    try {
      const deviceId = await this.getDeviceId();
      const response = await fetch('https://studenttracking.in:5173/api/auth/verifyCode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, code, deviceId }),
        credentials: 'include',
      });
      const data = await response.json();
      if (response.ok && data.message === 'success') {
        localStorage.setItem('token', data.token);
        localStorage.setItem('expiresAt', data.expiresAt);
        localStorage.setItem('user', JSON.stringify(data.user));
        localStorage.setItem('newLogin', 'true');
        this.setAutoLogout();
      }
      return data;
    } catch (error) {
      throw error;
    }
  }

  async verify2FA(userId, code) {
    try {
      const deviceId = await this.getDeviceId();
      const response = await fetch('https://studenttracking.in:5173/api/auth/verify2FA', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, code, deviceId }),
        credentials: 'include',
      });
      const data = await response.json();
      if (response.ok && data.message === 'success') {
        localStorage.setItem('token', data.token);
        localStorage.setItem('expiresAt', data.expiresAt);
        localStorage.setItem('user', JSON.stringify(data.user));
        localStorage.setItem('newLogin', 'true');
        this.setAutoLogout();
      }
      return data;
    } catch (error) {
      throw error;
    }
  }

  async refresh() {
    try {
      const deviceId = await this.getDeviceId();
      const response = await fetch('https://studenttracking.in:5173/api/auth/refresh', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'x-device-id': deviceId 
        },
        credentials: 'include',
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || 'Refresh failed');
      }
      localStorage.setItem('token', data.token);
      localStorage.setItem('expiresAt', data.expiresAt);
      localStorage.setItem('user', JSON.stringify(data.user));
      this.setAutoLogout();
      return data;
    } catch (error) {
      throw error;
    }
  }

  async googleSignIn() {
    try {
      const deviceId = await this.getDeviceId();
      const response = await fetch(`https://studenttracking.in:5173/api/auth/google?deviceId=${encodeURIComponent(deviceId)}`, {
        method: 'GET',
        credentials: 'include',
      });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Failed to initiate Google Sign-In');
      }
      const data = await response.json();
      return data.url;
    } catch (error) {
      throw error;
    }
  }

  async logout() {
    const token = localStorage.getItem('token');
    if (token) {
      try {
        await fetch('https://studenttracking.in:5173/api/auth/logout', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          credentials: 'include',
        });
      } catch (error) {
        console.error('Logout error:', error);
      }
    }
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
