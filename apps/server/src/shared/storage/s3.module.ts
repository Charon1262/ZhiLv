import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * 对象存储（开发期 MinIO，S3 协议）。
 * 代码只依赖 S3 接口，上云换 endpoint 即可。
 */
@Injectable()
export class S3Service {
  private readonly logger = new Logger(S3Service.name);
  private readonly client: S3Client;
  readonly bucket: string;

  constructor(config: ConfigService) {
    const endpoint = config.get<string>('S3_ENDPOINT');
    this.bucket = config.get<string>('S3_BUCKET') ?? 'zhilv';
    this.client = new S3Client({
      region: config.get<string>('S3_REGION') ?? 'us-east-1',
      endpoint: endpoint || undefined,
      forcePathStyle: config.get<boolean>('S3_FORCE_PATH_STYLE') ?? true,
      credentials:
        config.get<string>('S3_ACCESS_KEY') && config.get<string>('S3_SECRET_KEY')
          ? {
              accessKeyId: config.get<string>('S3_ACCESS_KEY') as string,
              secretAccessKey: config.get<string>('S3_SECRET_KEY') as string,
            }
          : undefined,
    });
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
    this.logger.log(`已上传 ${key}（${(body.length / 1024).toFixed(1)} KB）`);
  }

  /** 临时签名地址，默认 5 分钟 */
  async signedUrl(key: string, expiresIn = 300): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn },
    );
  }

  async remove(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  /**
   * 读取对象内容。
   * 头像等需要稳定地址的图片由服务端中转，而不是发临时签名地址——
   * 签名地址 5 分钟就过期，页面缓存失效后 `<img>` 会变破图。
   */
  async get(key: string): Promise<{ body: Buffer; contentType: string } | null> {
    try {
      const result = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      const bytes = await result.Body?.transformToByteArray();
      if (!bytes) return null;
      return {
        body: Buffer.from(bytes),
        contentType: result.ContentType ?? 'application/octet-stream',
      };
    } catch (error) {
      const name = (error as { name?: string }).name;
      if (name === 'NoSuchKey' || name === 'NotFound') return null;
      throw error;
    }
  }
}

@Global()
@Module({ providers: [S3Service], exports: [S3Service] })
export class StorageModule {}
