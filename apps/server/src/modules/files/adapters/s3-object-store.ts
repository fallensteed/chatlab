import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { S3Config } from '../../../config';
import type { ObjectStore, PresignedPut } from '../domain/ports';
import type { StoredObject } from '../domain/upload';

const SIGNED_PUT_HEADERS = new Set(['content-type', 'content-length']);
const NOT_FOUND_STATUS = 404;

function isNotFound(error: unknown): boolean {
  return error instanceof S3ServiceException && error.$metadata.httpStatusCode === NOT_FOUND_STATUS;
}

function createClient(config: S3Config, endpoint: string): S3Client {
  return new S3Client({
    endpoint,
    region: config.region,
    requestChecksumCalculation: 'WHEN_REQUIRED', // a presigned PUT has no body to checksum
    forcePathStyle: true, // SeaweedFS and most self-hosted stores have no bucket subdomains
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  });
}

class S3ObjectStore implements ObjectStore {
  private readonly internal: S3Client;
  private readonly signer: S3Client;
  private readonly bucket: string;

  constructor(config: S3Config) {
    this.internal = createClient(config, config.endpoint);
    this.signer = createClient(config, config.publicEndpoint);
    this.bucket = config.bucket;
  }

  async presignPut(
    key: string,
    contentType: string,
    sizeBytes: number,
    ttlSeconds: number,
  ): Promise<PresignedPut> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: contentType,
      ContentLength: sizeBytes,
    });
    const url = await getSignedUrl(this.signer, command, {
      expiresIn: ttlSeconds,
      signableHeaders: SIGNED_PUT_HEADERS,
      unhoistableHeaders: SIGNED_PUT_HEADERS,
    });
    return { url, headers: { 'Content-Type': contentType } };
  }

  presignGet(
    key: string,
    contentType: string,
    disposition: string,
    ttlSeconds: number,
  ): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseContentType: contentType,
      ResponseContentDisposition: disposition,
    });
    return getSignedUrl(this.signer, command, { expiresIn: ttlSeconds });
  }

  async head(key: string): Promise<StoredObject | null> {
    try {
      const found = await this.internal.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      // A stored object always reports both; the SDK types them as optional.
      return { sizeBytes: Number(found.ContentLength), contentType: String(found.ContentType) };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await this.internal.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

/** The ObjectStore port on an S3-compatible service; presigned URLs point at the public endpoint. */
export function createS3ObjectStore(config: S3Config): ObjectStore {
  return new S3ObjectStore(config);
}
