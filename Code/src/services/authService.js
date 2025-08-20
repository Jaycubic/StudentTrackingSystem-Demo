// services/authService.js
class AuthService {
  async login(email, password) {
    try {
      const response = await fetch('https://studenttracking.in:5173/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const data = await response.json();
      console.log('Server response:', data);

      if (response.ok) {
        if (data.message === 'verify' || data.message === 'redirect') {
          return data;
        } else if (data.message === 'success') {
          localStorage.setItem('token', data.token);
          localStorage.setItem('expiresAt', data.expiresAt);
          localStorage.setItem('refreshToken', data.refreshToken);
          localStorage.setItem('user', JSON.stringify(data.user));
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

  async refresh() {
    const refreshToken = localStorage.getItem('refreshToken');
    if (!refreshToken) {
      throw new Error('No refresh token available');
    }
    try {
      const response = await fetch('https://studenttracking.in:5173/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || 'Refresh failed');
      }
      localStorage.setItem('token', data.token);
      localStorage.setItem('expiresAt', data.expiresAt);
      localStorage.setItem('refreshToken', data.refreshToken);
      localStorage.setItem('user', JSON.stringify(data.user));
      this.setAutoLogout();
      return data;
    } catch (error) {
      throw error;
    }
  }

  logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('expiresAt');
    localStorage.removeItem('refreshToken');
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

  init() {
    if (this.isTokenExpired()) {
      const refreshToken = localStorage.getItem('refreshToken');
      if (refreshToken) {
        this.refresh().catch(() => this.logout());
      } else {
        this.logout();
      }
    } else {
      this.setAutoLogout();
    }
  }
}

export const authService = new AuthService();
