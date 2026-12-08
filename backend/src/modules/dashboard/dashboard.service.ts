import { dashboardRepository } from './dashboard.repository.js';
import { storageService } from '../../integrations/supabase/storage.service.js';

export class DashboardService {
  async getOverview() {
    const [stats, recentRows] = await Promise.all([
      dashboardRepository.getOverviewStats(),
      dashboardRepository.getDailyViolationsLast7Days(),
    ]);

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const buckets: { key: string; label: string }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      buckets.push({ key, label: dayNames[d.getDay()] });
    }

    const helmetCounts = new Array(7).fill(0);
    const vestCounts = new Array(7).fill(0);
    const otherCounts = new Array(7).fill(0);

    for (const row of recentRows) {
      const dayKey = new Date(row.createdAt).toISOString().slice(0, 10);
      const idx = buckets.findIndex((b) => b.key === dayKey);
      if (idx === -1) continue;

      const name = (row.ppeName || '').toLowerCase();
      if (name.includes('helmet') || name.includes('hardhat') || name.includes('head')) {
        helmetCounts[idx] += 1;
      } else if (name.includes('vest') || name.includes('jacket')) {
        vestCounts[idx] += 1;
      } else {
        otherCounts[idx] += 1;
      }
    }

    return {
      stats: {
        totalEmployees: stats.totalEmployees,
        registeredCameras: stats.registeredCameras,
        onlineCameras: stats.onlineCameras,
        workersDetectedToday: stats.workersDetectedToday,
        safeWorkers: stats.safeWorkers,
        unsafeWorkers: stats.unsafeWorkers,
        openViolations: stats.openViolations,
        compliancePercentage: stats.compliancePercentage,
      },
      compliancePieChart: {
        labels: ['Safe (Full PPE)', 'Unsafe (Missing PPE)'],
        data: [stats.safeWorkers, stats.unsafeWorkers],
      },
      dailyViolationsBarChart: {
        labels: buckets.map((b) => b.label),
        datasets: [
          { label: 'Helmet Violations', data: helmetCounts },
          { label: 'Safety Vest Violations', data: vestCounts },
          { label: 'Other PPE Violations', data: otherCounts },
        ],
      },
    };
  }

  async getRecentViolations(limit = 5) {
    const violations = await dashboardRepository.getRecentViolations(limit);
    return violations.map((v) => ({
      ...v,
      missingPPE: v.missingPPE ? [v.missingPPE] : ['Safety Gear'],
      snapshot: v.snapshot
        ? storageService.getPublicUrl(v.snapshot, storageService.violationsBucket)
        : null,
      created_at: v.timestamp,
      timestamp: v.timestamp ? new Date(v.timestamp).toLocaleString() : '',
    }));
  }

  async getCameraStatus(limit = 10) {
    return dashboardRepository.getCameraStatusList(limit);
  }

  async getViolationTrends() {
    return dashboardRepository.getViolationTrends();
  }

  async getZoneStats() {
    return dashboardRepository.getZoneComplianceStats();
  }
}

export const dashboardService = new DashboardService();
