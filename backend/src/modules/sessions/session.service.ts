import { eq } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { employees } from '../../db/schema/employees.js';
import { sessionRepository } from './session.repository.js';
import { cameraRepository } from '../cameras/camera.repository.js';
import { zoneRepository } from '../zones/zone.repository.js';
import { StartSessionInput, SessionQueryInput } from './session.schema.js';
import { NotFoundError, BadRequestError } from '../../utils/errors.js';
import { aiClient } from '../../integrations/ai/ai-client.js';

export class SessionService {
  async getSessions(query: SessionQueryInput) {
    return sessionRepository.findPaginated(query);
  }

  async getSessionById(id: string) {
    const session = await sessionRepository.findById(id);
    if (!session) throw new NotFoundError(`Monitoring session with ID ${id}`);
    return session;
  }

  async startSession(input: StartSessionInput, adminId?: string) {
    // 1. Validate camera exists
    const camera = await cameraRepository.findById(input.camera_id);
    if (!camera) throw new NotFoundError(`Camera with ID ${input.camera_id}`);

    if (camera.status === 'Offline') {
      throw new BadRequestError(`Cannot start monitoring on Offline camera '${camera.name}'`);
    }

    // 2. Fetch required PPE for the camera's zone (or fallback to industrial safety baseline)
    let requiredPpeNames: string[] = [];
    if (camera.zone_id) {
      const requirements = await zoneRepository.getZonePpeRequirements(camera.zone_id);
      requiredPpeNames = requirements
        .filter((r) => r.mandatory && r.ppe_name)
        .map((r) => r.ppe_name as string);
    }
    if (requiredPpeNames.length === 0) {
      requiredPpeNames = ['Hardhat', 'High-Vis Vest'];
    }

    // 3. Create active session record in DB
    // Verify adminId exists in employees table to satisfy fk_sessions_created_by constraint
    let validCreatorId: string | null = null;
    if (adminId) {
      try {
        const emp = await db
          .select({ id: employees.id })
          .from(employees)
          .where(eq(employees.id, adminId))
          .limit(1);
        if (emp.length > 0) {
          validCreatorId = adminId;
        }
      } catch {
        validCreatorId = null;
      }
    }

    const session = await sessionRepository.create({
      camera_id: input.camera_id,
      mode: input.mode,
      frame_interval_seconds: input.frame_interval_seconds,
      start_time: new Date(),
      status: 'running',
      created_by: validCreatorId,
    });

    // 4. Notify Python AI worker to initiate RTSP inference loop
    const aiResult = await aiClient.startStreamProcessing({
      sessionId: session.id,
      cameraId: camera.id,
      rtspUrl: camera.rtsp_url || '',
      zoneId: camera.zone_id || '',
      requiredPpe: requiredPpeNames,
      frameIntervalSeconds: input.frame_interval_seconds,
    });

    return {
      session,
      camera: {
        id: camera.id,
        name: camera.name,
        zone_name: camera.zone_name,
      },
      aiWorker: aiResult,
    };
  }

  async stopSession(id: string) {
    let session = null;
    try {
      session = await this.getSessionById(id);
    } catch {
      // Session may not exist in DB (e.g. preview mode or test)
    }

    try {
      await sessionRepository.update(id, {
        status: 'stopped',
        end_time: new Date(),
      });
    } catch {
      // Silent fallback if DB update fails
    }

    // Always notify AI worker to terminate hardware capture loop and inference threads
    await aiClient.stopStreamProcessing({ sessionId: id });

    return {
      session: session ? { ...session, status: 'stopped' } : { id, status: 'stopped' },
      message: 'Monitoring session stopped successfully',
    };
  }

  async stopAllSessions() {
    let stoppedCount = 0;
    try {
      const stopped = await sessionRepository.stopAllRunning();
      stoppedCount = stopped.length;
    } catch {
      // Fallback safely if DB unavailable
    }
    await aiClient.stopAllStreams();
    return {
      stoppedCount,
      message: 'All monitoring sessions and AI streams stopped successfully',
    };
  }
}

export const sessionService = new SessionService();
