import { FastifyRequest, FastifyReply } from 'fastify';
import { reportService } from './report.service.js';
import { employeeReportParamSchema } from './report.schema.js';
import { sendSuccess } from '../../utils/response.js';

export class ReportController {
  async getOverview(_request: FastifyRequest, reply: FastifyReply) {
    const data = await reportService.getReportsData();
    return sendSuccess(reply, data, 200);
  }

  async getEmployeeReport(request: FastifyRequest, reply: FastifyReply) {
    const { id } = employeeReportParamSchema.parse(request.params);
    const report = await reportService.getEmployeeReport(id);
    return sendSuccess(reply, report, 200);
  }

  async exportPdf(_request: FastifyRequest, reply: FastifyReply) {
    const result = await reportService.exportReport('pdf');
    return sendSuccess(reply, result, 200);
  }

  async exportExcel(_request: FastifyRequest, reply: FastifyReply) {
    const result = await reportService.exportReport('excel');
    return sendSuccess(reply, result, 200);
  }

  async downloadPdf(_request: FastifyRequest, reply: FastifyReply) {
    const { filename, content } = await reportService.generatePdfFile();
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .send(content);
  }

  async downloadCsv(_request: FastifyRequest, reply: FastifyReply) {
    const { filename, content } = await reportService.generateCsvFile();
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .send(content);
  }
}

export const reportController = new ReportController();
