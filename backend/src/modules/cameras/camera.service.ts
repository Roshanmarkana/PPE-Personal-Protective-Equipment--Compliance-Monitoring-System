import { cameraRepository } from './camera.repository.js';
import { CreateCameraInput, UpdateCameraInput, CameraQueryInput } from './camera.schema.js';
import { NotFoundError } from '../../utils/errors.js';

function maskRtspUrl(url?: string | null): string | null {
  if (!url) return null;
  // Replace password/credentials in rtsp://user:pass@host:port/path
  return url.replace(/rtsp:\/\/([^:]+):([^@]+)@/i, 'rtsp://$1:******@');
}

function sanitizeRtspUrl(url?: string | null): string | null {
  if (!url) return null;
  let trimmed = url.trim();
  if (trimmed.toLowerCase().startsWith('rtsp://http://') || trimmed.toLowerCase().startsWith('rtsp://https://')) {
    trimmed = trimmed.replace(/^rtsp:\/\//i, '').replace(/:554\/live$/i, '');
  } else if (/^rtsp:\/\/\d+(?::\d+)?(?:\/.*)?$/i.test(trimmed)) {
    const match = trimmed.match(/^rtsp:\/\/(\d+)/i);
    if (match) trimmed = match[1];
  }
  return trimmed;
}

export class CameraService {
  async getAllCameras(query: CameraQueryInput) {
    const cams = await cameraRepository.findAll(query);
    return cams.map((cam) => {
      const masked = maskRtspUrl(cam.rtsp_url);
      return {
        ...cam,
        rtsp_url: masked,
        masked_rtsp_url: masked,
      };
    });
  }

  async getCameraById(id: string) {
    const cam = await cameraRepository.findById(id);
    if (!cam) throw new NotFoundError(`Camera with ID ${id}`);
    const masked = maskRtspUrl(cam.rtsp_url);
    return {
      ...cam,
      rtsp_url: masked,
      masked_rtsp_url: masked,
    };
  }

  async createCamera(input: CreateCameraInput) {
    const created = await cameraRepository.create({
      name: input.name,
      camera_type: input.camera_type || 'PTZ 4K Dome',
      ip_address: input.ip_address || null,
      zone_id: input.zone_id || null,
      rtsp_url: sanitizeRtspUrl(input.rtsp_url),
      location_notes: input.location_notes || null,
      status: input.status,
    });
    const masked = maskRtspUrl(created.rtsp_url);
    return {
      ...created,
      rtsp_url: masked,
      masked_rtsp_url: masked,
    };
  }

  async updateCamera(id: string, input: UpdateCameraInput) {
    await this.getCameraById(id);
    const payload: Record<string, unknown> = { ...input };
    if (input.rtsp_url !== undefined) {
      // Preserve existing password if client submits back the masked RTSP URL
      if (input.rtsp_url && input.rtsp_url.includes(':******@')) {
        delete payload.rtsp_url;
      } else {
        payload.rtsp_url = sanitizeRtspUrl(input.rtsp_url);
      }
    }
    const updated = await cameraRepository.update(id, payload as any);
    const masked = maskRtspUrl(updated?.rtsp_url);
    return {
      ...updated,
      rtsp_url: masked,
      masked_rtsp_url: masked,
    };
  }

  async deleteCamera(id: string) {
    await this.getCameraById(id);
    return cameraRepository.delete(id);
  }
}

export const cameraService = new CameraService();
