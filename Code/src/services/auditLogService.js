import axios from 'axios';

const API_URL = 'https://studenttracking.in:5173/api/audit-logs';

class AuditLogService {
    getAuthHeaders() {
        const token = localStorage.getItem('token');
        return { Authorization: `Bearer ${token}` };
    }

    async getLogs(page = 1, filters = {}) {
        const headers = this.getAuthHeaders();
        try {
            const response = await axios.get(API_URL, {
                headers,
                params: {
                    page,
                    ...filters
                }
            });
            return response.data;
        } catch (error) {
            console.error('Error fetching audit logs:', error.response?.data || error.message);
            throw error;
        }
    }
}

export const auditLogService = new AuditLogService();
