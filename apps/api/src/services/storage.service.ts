import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

export interface PresignedUploadResult {
  uploadUrl: string;
  fileKey: string;
}

interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function stripQuotes(val: string | undefined): string {
  return (val || '').trim().replace(/^"|"$/g, '');
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

export class StorageService {
  private bucket: string;

  constructor(bucket: string = stripQuotes(process.env.S3_BUCKET_NAME || process.env.S3_BUCKET) || 'pronex-drawings') {
    this.bucket = bucket;
  }

  private getS3Config(): S3Config | null {
    // Allow isolated tests or explicit LOCAL_STORAGE_DIR to force local disk
    if (process.env.LOCAL_STORAGE_DIR || process.env.NODE_ENV === 'test') {
      return null;
    }
    const provider = stripQuotes(process.env.STORAGE_PROVIDER).toLowerCase();
    const endpoint = stripQuotes(process.env.S3_ENDPOINT);
    const bucket = stripQuotes(process.env.S3_BUCKET_NAME || process.env.S3_BUCKET) || this.bucket;
    const accessKeyId = stripQuotes(process.env.S3_ACCESS_KEY_ID);
    const secretAccessKey = stripQuotes(process.env.S3_SECRET_ACCESS_KEY);
    const region = stripQuotes(process.env.S3_REGION) || 'auto';

    if (
      (provider === 'cloudflare_r2' || provider === 's3' || endpoint) &&
      endpoint &&
      bucket &&
      accessKeyId &&
      secretAccessKey
    ) {
      return {
        endpoint: endpoint.replace(/\/+$/, ''),
        region,
        bucket,
        accessKeyId,
        secretAccessKey,
      };
    }
    return null;
  }

  isRemoteObjectStorageActive(): boolean {
    return this.getS3Config() !== null;
  }

  private async s3Request(
    cfg: S3Config,
    method: 'PUT' | 'GET' | 'HEAD' | 'DELETE',
    fileKey: string,
    body?: Buffer,
    contentType?: string,
  ): Promise<Response> {
    const cleanKey = fileKey.replace(/^\/+/, '').replace(/\\/g, '/');
    const encodedKey = cleanKey.split('/').map(encodeURIComponent).join('/');
    const baseUrl = new URL(cfg.endpoint);
    const canonicalUri = `/${encodeURIComponent(cfg.bucket)}/${encodedKey}`;
    const url = `${baseUrl.origin}${canonicalUri}`;

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(body ?? '');

    const headers: Record<string, string> = {
      host: baseUrl.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };
    if (contentType) {
      headers['content-type'] = contentType;
    }

    const signedHeaderKeys = Object.keys(headers).sort();
    const canonicalHeaders = signedHeaderKeys.map((k) => `${k}:${headers[k]}\n`).join('');
    const signedHeaders = signedHeaderKeys.join(';');

    const canonicalRequest = [
      method,
      canonicalUri,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, cfg.region);
    const kService = hmacSha256(kRegion, 's3');
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const fetchHeaders: Record<string, string> = {
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    };
    if (contentType) {
      fetchHeaders['content-type'] = contentType;
    }

    return fetch(url, {
      method,
      headers: fetchHeaders,
      body: body ? new Uint8Array(body) : undefined,
    });
  }

  getStorageRoot(): string {
    return process.env.LOCAL_STORAGE_DIR
      ? path.resolve(process.env.LOCAL_STORAGE_DIR)
      : path.resolve(process.cwd(), 'storage');
  }

  private resolveSafePath(fileKey: string): string {
    const root = this.getStorageRoot();
    const cleaned = fileKey.replace(/^\/+/, '').replace(/\\/g, '/');
    const resolved = path.resolve(root, cleaned);
    if (!resolved.startsWith(root + path.sep) && resolved !== root) {
      throw new Error('Invalid file key path');
    }
    return resolved;
  }

  async saveFile(fileKey: string, data: Buffer): Promise<{ sizeBytes: number; fullPath: string }> {
    const s3 = this.getS3Config();
    if (s3) {
      const res = await this.s3Request(s3, 'PUT', fileKey, data, 'application/octet-stream');
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Object storage upload failed (${res.status}): ${errText.slice(0, 200)}`);
      }
      return { sizeBytes: data.length, fullPath: `r2://${s3.bucket}/${fileKey}` };
    }

    const fullPath = this.resolveSafePath(fileKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, data);
    return { sizeBytes: data.length, fullPath };
  }

  async readFile(fileKey: string): Promise<Buffer | null> {
    const s3 = this.getS3Config();
    if (s3) {
      try {
        const res = await this.s3Request(s3, 'GET', fileKey);
        if (!res.ok) return null;
        return Buffer.from(await res.arrayBuffer());
      } catch {
        return null;
      }
    }

    try {
      const fullPath = this.resolveSafePath(fileKey);
      return await fs.readFile(fullPath);
    } catch {
      return null;
    }
  }

  async getFileSize(fileKey: string): Promise<number | null> {
    const s3 = this.getS3Config();
    if (s3) {
      try {
        const res = await this.s3Request(s3, 'HEAD', fileKey);
        if (!res.ok) return null;
        const len = Number(res.headers.get('content-length'));
        return Number.isFinite(len) ? len : null;
      } catch {
        return null;
      }
    }

    try {
      const fullPath = this.resolveSafePath(fileKey);
      const stat = await fs.stat(fullPath);
      return stat.size;
    } catch {
      return null;
    }
  }

  async fileExists(fileKey: string): Promise<boolean> {
    return (await this.getFileSize(fileKey)) !== null;
  }

  async deleteFile(fileKey: string): Promise<void> {
    const s3 = this.getS3Config();
    if (s3) {
      try {
        await this.s3Request(s3, 'DELETE', fileKey);
      } catch {
        // ignore missing object
      }
      return;
    }

    try {
      const fullPath = this.resolveSafePath(fileKey);
      await fs.unlink(fullPath);
    } catch {
      // ignore missing file
    }
  }

  /**
   * Generates upload URL for local/staging file transfer
   */
  async generatePresignedUploadUrl(
    projectCode: string,
    filename: string
  ): Promise<PresignedUploadResult> {
    const timestamp = Date.now();
    const sanitizedFilename = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const fileKey = `projects/${projectCode}/${timestamp}_${sanitizedFilename}`;
    const uploadUrl = `/api/vault/upload-bytes`;

    return {
      uploadUrl,
      fileKey,
    };
  }

  /**
   * Generates download/preview URL for authorized users
   */
  async generatePresignedDownloadUrl(fileKey: string, _expiresInSeconds: number = 3600): Promise<string> {
    return `/api/vault/file?key=${encodeURIComponent(fileKey)}`;
  }
}

export const storageService = new StorageService();
