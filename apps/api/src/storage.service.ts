import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

@Injectable()
export abstract class StorageService {
  abstract upload(key: string, body: Buffer, contentType: string): Promise<void>;
  abstract remove(key: string): Promise<void>;
  abstract readUrl(key: string): Promise<string>;
  abstract download(key: string): Promise<{ body: Buffer; contentType: string | null }>;
}

@Injectable()
export class S3StorageService extends StorageService {
  private readonly bucket = process.env.S3_BUCKET;
  private readonly client = new S3Client({
    region: process.env.S3_REGION ?? 'ap-south-1',
    ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT, forcePathStyle: true } : {}),
  });

  private getBucket() {
    if (!this.bucket) throw new ServiceUnavailableException({ code: 'STORAGE_NOT_CONFIGURED', message: 'S3 storage is not configured' });
    return this.bucket;
  }

  async upload(key: string, body: Buffer, contentType: string) {
    await this.client.send(new PutObjectCommand({ Bucket: this.getBucket(), Key: key, Body: body, ContentType: contentType }));
  }

  async remove(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.getBucket(), Key: key }));
  }

  async readUrl(key: string) {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.getBucket(), Key: key }), { expiresIn: 300 });
  }

  async download(key: string) {
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.getBucket(), Key: key }));
    if (!result.Body) throw new Error('Stored object has no body');
    return { body: Buffer.from(await result.Body.transformToByteArray()), contentType: result.ContentType ?? null };
  }
}
