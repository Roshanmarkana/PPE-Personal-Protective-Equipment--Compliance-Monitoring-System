import { reportRepository } from './report.repository.js';
import { NotFoundError } from '../../utils/errors.js';

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapePdfText(text: string): string {
  return text
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function buildSimplePdf(lines: string[]): Buffer {
  const pageLines = lines.slice(0, 48);
  const contentOps: string[] = ['BT', '/F1 14 Tf', '50 770 Td', `(${escapePdfText(pageLines[0] || 'SafeGuard AI Compliance Report')}) Tj`, '/F1 10 Tf', '0 -22 Td'];

  for (let i = 1; i < pageLines.length; i++) {
    contentOps.push(`(${escapePdfText(pageLines[i])}) Tj`, '0 -14 Td');
  }
  contentOps.push('ET');
  const streamData = contentOps.join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamData, 'utf8')} >>\nstream\n${streamData}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

export class ReportService {
  async getReportsData() {
    const [summary, deptRankings, weeklyRows, monthlyData] = await Promise.all([
      reportRepository.getMonthlySummary(),
      reportRepository.getDepartmentRankings(),
      reportRepository.getWeeklyViolationsLast4Weeks(),
      reportRepository.getMonthlyDetectionsAndViolations(6),
    ]);

    // Aggregate last 4 weeks dynamically
    const weekCounts = [0, 0, 0, 0];
    const nowMs = Date.now();
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    for (const row of weeklyRows) {
      const diff = nowMs - new Date(row.createdAt).getTime();
      const idx = 3 - Math.min(3, Math.max(0, Math.floor(diff / weekMs)));
      weekCounts[idx] += 1;
    }

    // Aggregate last 6 months compliance dynamically
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthBuckets: { yearMonth: string; label: string; scans: number; unsafeDetIds: Set<string> }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - i);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthBuckets.push({
        yearMonth: ym,
        label: monthNames[d.getMonth()],
        scans: 0,
        unsafeDetIds: new Set<string>(),
      });
    }

    for (const det of monthlyData.detRows) {
      const d = new Date(det.detectedAt);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const bucket = monthBuckets.find((b) => b.yearMonth === ym);
      if (bucket) bucket.scans += 1;
    }

    for (const vio of monthlyData.vioRows) {
      const d = new Date(vio.createdAt);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const bucket = monthBuckets.find((b) => b.yearMonth === ym);
      if (bucket && vio.detectionId) bucket.unsafeDetIds.add(vio.detectionId);
    }

    const monthlyLabels = monthBuckets.map((b) => b.label);
    const monthlyValues = monthBuckets.map((b) => {
      if (b.scans === 0) return 100;
      const safe = Math.max(0, b.scans - b.unsafeDetIds.size);
      return Number(((safe / b.scans) * 100).toFixed(1));
    });

    const departmentViolations = deptRankings.map((dept) => {
      const vio = dept.violations || 0;
      const comp = Math.max(0, 100 - vio * 3);
      return {
        department: dept.department,
        violations: vio,
        compliance: `${comp}%`,
      };
    });

    return {
      summary,
      weeklyViolations: {
        labels: ['Week 1', 'Week 2', 'Week 3', 'Week 4'],
        data: weekCounts,
      },
      monthlyCompliance: {
        labels: monthlyLabels,
        data: monthlyValues,
      },
      departmentViolations,
    };
  }

  async getEmployeeReport(id: string) {
    const report = await reportRepository.getEmployeeReport(id);
    if (!report) {
      throw new NotFoundError(`Employee with ID ${id}`);
    }
    return report;
  }

  async exportReport(format: 'pdf' | 'excel') {
    const dateStamp = new Date().toISOString().split('T')[0];
    return {
      format,
      generatedAt: new Date().toISOString(),
      filename: `ppe-compliance-report-${dateStamp}.${format === 'pdf' ? 'pdf' : 'csv'}`,
      downloadUrl: `/api/reports/download/${format === 'pdf' ? 'pdf' : 'csv'}`,
      message: `${format.toUpperCase()} compliance export ready for download`,
    };
  }

  async generateCsvFile(): Promise<{ filename: string; content: Buffer }> {
    const [reportData, recentViolations] = await Promise.all([
      this.getReportsData(),
      reportRepository.getRecentViolationsForExport(100),
    ]);

    const lines: string[] = [
      'SafeGuard AI - PPE Compliance Audit Report',
      `Generated At,${escapeCsvCell(new Date().toISOString())}`,
      '',
      'Summary Metric,Value',
      `Total AI Scans (30d),${escapeCsvCell(reportData.summary.totalScansMonth)}`,
      `Average Compliance (%),${escapeCsvCell(reportData.summary.avgCompliance)}`,
      `Total Violations (30d),${escapeCsvCell(reportData.summary.totalViolationsMonth)}`,
      `Top Non-Compliant Gear,${escapeCsvCell(reportData.summary.topViolatingPPE)}`,
      '',
      'Department,Violations,Compliance Rate',
      ...reportData.departmentViolations.map(
        (d) => `${escapeCsvCell(d.department)},${escapeCsvCell(d.violations)},${escapeCsvCell(d.compliance)}`
      ),
      '',
      'Violation ID,Employee Code,Employee Name,Zone,Missing PPE,Severity,Status,Created At',
      ...recentViolations.map((v) =>
        [
          v.id,
          v.employeeCode || 'N/A',
          v.employeeName || 'Unregistered',
          v.zoneName || 'General',
          v.ppeName || 'Unknown',
          v.severity,
          v.status,
          v.createdAt ? new Date(v.createdAt).toISOString() : '',
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];

    const dateStamp = new Date().toISOString().split('T')[0];
    // UTF-8 BOM ensures Excel opens accented characters cleanly
    const content = Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
    return { filename: `ppe-compliance-report-${dateStamp}.csv`, content };
  }

  async generatePdfFile(): Promise<{ filename: string; content: Buffer }> {
    const [reportData, recentViolations] = await Promise.all([
      this.getReportsData(),
      reportRepository.getRecentViolationsForExport(25),
    ]);

    const lines: string[] = [
      'SafeGuard AI - PPE Safety Compliance Audit Report',
      `Generated: ${new Date().toISOString()}`,
      '------------------------------------------------------------------------',
      `Total AI Scans (30 Days): ${reportData.summary.totalScansMonth}`,
      `Average Compliance Rate:  ${reportData.summary.avgCompliance}%`,
      `Total Violations (30d):   ${reportData.summary.totalViolationsMonth}`,
      `Top Non-Compliant PPE:    ${reportData.summary.topViolatingPPE}`,
      '',
      'DEPARTMENT BREAKDOWN:',
      ...(reportData.departmentViolations.length > 0
        ? reportData.departmentViolations.map(
            (d) => `  - ${d.department}: ${d.violations} violations (${d.compliance} compliance)`
          )
        : ['  - No department data recorded']),
      '',
      'RECENT VIOLATION INCIDENTS:',
      ...(recentViolations.length > 0
        ? recentViolations.map(
            (v) =>
              `  - [${v.severity}/${v.status}] ${v.employeeName || 'Unregistered'} | ${v.zoneName || 'Plant'} | Missing: ${v.ppeName || 'PPE'} (${new Date(v.createdAt).toISOString().slice(0, 16)})`
          )
        : ['  - No violation incidents recorded']),
    ];

    const dateStamp = new Date().toISOString().split('T')[0];
    return {
      filename: `ppe-compliance-report-${dateStamp}.pdf`,
      content: buildSimplePdf(lines),
    };
  }
}

export const reportService = new ReportService();
