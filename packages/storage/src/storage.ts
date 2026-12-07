import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface StorageConfig {
  /** S3 API endpoint: https://<account>.r2.cloudflarestorage.com, or http://localhost:8333 locally. */
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  privateBucket: string;
  publicBucket: string;
  /** Base URL that serves the public bucket (R2 custom domain, or SeaweedFS locally). */
  publicBaseUrl: string;
}

export type Visibility = 'private' | 'public';

export interface Storage {
  put(visibility: Visibility, key: string, body: Uint8Array, contentType: string): Promise<void>;
  delete(visibility: Visibility, key: string): Promise<void>;
  /** Short-lived URL for a private object. Callers must check permissions first. */
  signedReadUrl(key: string, ttlSeconds?: number): Promise<string>;
  publicUrl(key: string): string;
}

export function createStorage(config: StorageConfig): Storage {
  const client = new S3Client({
    endpoint: config.endpoint,
    region: 'auto', // R2 ignores the region; the SDK requires one.
    forcePathStyle: true,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  });
  const bucket = (visibility: Visibility) =>
    visibility === 'private' ? config.privateBucket : config.publicBucket;

  return {
    async put(visibility, key, body, contentType) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket(visibility),
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl:
            visibility === 'public' ? 'public, max-age=31536000, immutable' : 'private, no-store',
        }),
      );
    },
    async delete(visibility, key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket(visibility), Key: key }));
    },
    signedReadUrl(key, ttlSeconds = 300) {
      return getSignedUrl(
        client,
        new GetObjectCommand({ Bucket: config.privateBucket, Key: key }),
        {
          expiresIn: ttlSeconds,
        },
      );
    },
    publicUrl(key) {
      return `${config.publicBaseUrl.replace(/\/$/, '')}/${key}`;
    },
  };
}

/** Object keys. Names never contain user input, only ids. */
export const storageKeys = {
  mechanicDocument: (mechanicId: string, documentId: string, extension: string) =>
    `mechanics/${mechanicId}/documents/${documentId}.${extension}`,
  avatar: (userId: string, fileId: string, extension: string) =>
    `avatars/${userId}/${fileId}.${extension}`,
};
