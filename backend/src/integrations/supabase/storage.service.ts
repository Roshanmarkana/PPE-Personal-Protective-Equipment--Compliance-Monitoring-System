import fs from 'fs/promises';
import path from 'path';
import { getSupabaseClient } from './supabase-client.js';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export interface UploadFileOptions {
  bucket?: string;
  path: string;
  fileBuffer: Buffer;
  contentType: string;
}

const LOCAL_UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');

export class StorageService {
  public employeeBucket = env.SUPABASE_EMPLOYEE_BUCKET || 'employee-photos';
  public violationsBucket = env.SUPABASE_VIOLATIONS_BUCKET || 'violation-snapshots';

  public isSupabaseConfigured(): boolean {
    return (
      Boolean(env.SUPABASE_URL) &&
      !env.SUPABASE_URL.includes('example.supabase.co') &&
      !env.SUPABASE_URL.includes('your-project.supabase.co') &&
      Boolean(env.SUPABASE_SERVICE_ROLE_KEY) &&
      env.SUPABASE_SERVICE_ROLE_KEY !== 'service-role-key' &&
      env.SUPABASE_SERVICE_ROLE_KEY !== 'your-supabase-service-role-key'
    );
  }

  async uploadFile(options: UploadFileOptions): Promise<string> {
    const bucket = options.bucket || this.determineBucket(options.path);

    if (this.isSupabaseConfigured()) {
      const supabase = getSupabaseClient();
      const { data, error } = await supabase.storage
        .from(bucket)
        .upload(options.path, options.fileBuffer, {
          contentType: options.contentType,
          upsert: true,
        });

      if (!error && data?.path) {
        return data.path;
      }

      logger.warn(
        { error, path: options.path, bucket },
        'Supabase Storage upload failed; falling back to local uploads directory'
      );
    }

    // Local filesystem fallback when Supabase Storage is unconfigured/offline
    const safeRelative = options.path.replace(/^[/\\]+/, '');
    const targetPath = path.resolve(LOCAL_UPLOADS_DIR, bucket, safeRelative);
    if (!targetPath.startsWith(LOCAL_UPLOADS_DIR)) {
      throw new Error('Invalid storage file path');
    }
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, options.fileBuffer);
    return `local://${bucket}/${safeRelative.replace(/\\/g, '/')}`;
  }

  getPublicUrl(storagePath: string, bucket?: string): string {
    if (!storagePath) return '';
    if (storagePath.startsWith('http://') || storagePath.startsWith('https://')) {
      return storagePath;
    }

    if (storagePath.startsWith('local://')) {
      const rest = storagePath.slice('local://'.length);
      return `/api/files/uploads/${rest}`;
    }

    // Handle local snapshot fallback path saved by Python AI Worker (e.g. .../snapshots/<session>/<file>.jpg)
    const normalized = storagePath.replace(/\\/g, '/');
    const snapshotsIdx = normalized.lastIndexOf('/snapshots/');
    if (snapshotsIdx !== -1) {
      const rel = normalized.slice(snapshotsIdx + '/snapshots/'.length);
      return `/api/files/snapshots/${rel}`;
    }
    if (normalized.startsWith('snapshots/')) {
      return `/api/files/${normalized}`;
    }

    const supabase = getSupabaseClient();
    const targetBucket = bucket || this.determineBucket(storagePath);
    const { data } = supabase.storage.from(targetBucket).getPublicUrl(storagePath);
    return data.publicUrl;
  }

  async deleteFile(storagePath: string, bucket?: string): Promise<void> {
    if (storagePath.startsWith('local://')) {
      const rest = storagePath.slice('local://'.length);
      const targetPath = path.resolve(LOCAL_UPLOADS_DIR, rest);
      if (targetPath.startsWith(LOCAL_UPLOADS_DIR)) {
        await fs.rm(targetPath, { force: true });
      }
      return;
    }

    const supabase = getSupabaseClient();
    const targetBucket = bucket || this.determineBucket(storagePath);
    const { error } = await supabase.storage.from(targetBucket).remove([storagePath]);

    if (error) {
      logger.error({ error, path: storagePath, targetBucket }, 'Failed to delete file from Supabase Storage');
      throw new Error(`Storage delete failed: ${error.message}`);
    }
  }

  getEmployeePhotoPath(employeeId: string, filename: string): string {
    return `${employeeId}/${filename}`;
  }

  getViolationSnapshotPath(violationId: string, timestamp: Date = new Date()): string {
    const year = timestamp.getFullYear();
    const month = String(timestamp.getMonth() + 1).padStart(2, '0');
    return `${year}/${month}/${violationId}.jpg`;
  }

  private determineBucket(storagePath: string): string {
    if (storagePath.includes('violations') || /^\d{4}\/\d{2}\//.test(storagePath)) {
      return this.violationsBucket;
    }
    return this.employeeBucket;
  }
}

export const storageService = new StorageService();
