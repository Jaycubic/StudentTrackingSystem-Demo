import { mockAuditLogs } from '../mocks/mockData';

class AuditLogService {
    async getLogs(page = 1, filters = {}) {
        // Demo mode: Return mock logs
        const limit = 20;
        const startIndex = (page - 1) * limit;
        const paginatedLogs = mockAuditLogs.slice(startIndex, startIndex + limit);

        return {
            logs: paginatedLogs,
            total: mockAuditLogs.length,
            pages: Math.ceil(mockAuditLogs.length / limit)
        };
    }
}

export const auditLogService = new AuditLogService();
