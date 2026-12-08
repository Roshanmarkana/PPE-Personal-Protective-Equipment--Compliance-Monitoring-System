import { sql, eq, desc } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { violations } from '../../db/schema/violations.js';
import { departments } from '../../db/schema/departments.js';
import { employees } from '../../db/schema/employees.js';
import { zones } from '../../db/schema/zones.js';
import { ppeItems } from '../../db/schema/ppe-items.js';
import { detections } from '../../db/schema/detections.js';

export class ReportRepository {
  async getMonthlySummary() {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const [scans] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(detections)
      .where(sql`${detections.detected_at} >= ${thirtyDaysAgo.toISOString()}`);

    const [totalViolations] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(violations)
      .where(sql`${violations.created_at} >= ${thirtyDaysAgo.toISOString()}`);

    const [unsafeDetections] = await db
      .select({ count: sql<number>`count(distinct ${violations.detection_id})::int` })
      .from(violations)
      .where(sql`${violations.created_at} >= ${thirtyDaysAgo.toISOString()}`);

    const topGear = await db
      .select({
        name: ppeItems.name,
        count: sql<number>`count(*)::int`,
      })
      .from(violations)
      .leftJoin(ppeItems, eq(violations.ppe_item_id, ppeItems.id))
      .groupBy(ppeItems.name)
      .orderBy(sql`count(*) desc`)
      .limit(1);

    const totalScansMonth = scans?.count ?? 0;
    const violationsMonth = totalViolations?.count ?? 0;
    const unsafeCount = unsafeDetections?.count ?? 0;
    const safeScans = Math.max(0, totalScansMonth - unsafeCount);
    const avgCompliance =
      totalScansMonth > 0
        ? Number(((safeScans / totalScansMonth) * 100).toFixed(1))
        : 100;

    return {
      totalScansMonth,
      avgCompliance,
      totalViolationsMonth: violationsMonth,
      topViolatingPPE: topGear[0]?.name || 'None',
    };
  }

  async getWeeklyViolationsLast4Weeks() {
    const twentyEightDaysAgo = new Date();
    twentyEightDaysAgo.setDate(twentyEightDaysAgo.getDate() - 28);

    return db
      .select({ createdAt: violations.created_at })
      .from(violations)
      .where(sql`${violations.created_at} >= ${twentyEightDaysAgo.toISOString()}`);
  }

  async getMonthlyDetectionsAndViolations(monthsCount = 6) {
    const startDate = new Date();
    startDate.setMonth(startDate.getMonth() - (monthsCount - 1));
    startDate.setDate(1);
    startDate.setHours(0, 0, 0, 0);

    const [detRows, vioRows] = await Promise.all([
      db
        .select({ detectedAt: detections.detected_at })
        .from(detections)
        .where(sql`${detections.detected_at} >= ${startDate.toISOString()}`),
      db
        .select({ createdAt: violations.created_at, detectionId: violations.detection_id })
        .from(violations)
        .where(sql`${violations.created_at} >= ${startDate.toISOString()}`),
    ]);

    return { detRows, vioRows };
  }

  async getDepartmentRankings() {
    return db
      .select({
        department: departments.name,
        violations: sql<number>`count(${violations.id})::int`,
      })
      .from(departments)
      .leftJoin(zones, eq(departments.id, zones.department_id))
      .leftJoin(violations, eq(zones.id, violations.zone_id))
      .groupBy(departments.id, departments.name)
      .orderBy(sql`count(${violations.id}) desc`);
  }

  async getRecentViolationsForExport(limit = 100) {
    return db
      .select({
        id: violations.id,
        employeeName: employees.name,
        employeeCode: employees.employee_code,
        zoneName: zones.name,
        ppeName: ppeItems.name,
        severity: violations.severity,
        status: violations.status,
        createdAt: violations.created_at,
      })
      .from(violations)
      .leftJoin(employees, eq(violations.employee_id, employees.id))
      .leftJoin(zones, eq(violations.zone_id, zones.id))
      .leftJoin(ppeItems, eq(violations.ppe_item_id, ppeItems.id))
      .orderBy(desc(violations.created_at))
      .limit(limit);
  }

  async getEmployeeReport(employeeId: string) {
    const [emp] = await db
      .select({
        id: employees.id,
        name: employees.name,
        code: employees.employee_code,
        department: departments.name,
      })
      .from(employees)
      .leftJoin(departments, eq(employees.department_id, departments.id))
      .where(eq(employees.id, employeeId));

    if (!emp) return null;

    const empViolations = await db
      .select({
        id: violations.id,
        ppeItem: ppeItems.name,
        severity: violations.severity,
        status: violations.status,
        createdAt: violations.created_at,
      })
      .from(violations)
      .leftJoin(ppeItems, eq(violations.ppe_item_id, ppeItems.id))
      .where(eq(violations.employee_id, employeeId))
      .orderBy(desc(violations.created_at));

    return {
      employee: emp,
      totalViolations: empViolations.length,
      violations: empViolations,
    };
  }
}

export const reportRepository = new ReportRepository();
