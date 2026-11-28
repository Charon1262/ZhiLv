import { Global, Injectable, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';

/**
 * 手机号加解密与索引哈希（ADR-12）。
 * - 密文用于展示与回填，落 phone_cipher
 * - HMAC 用于唯一性与精确查询，落 phone_hash（不可逆）
 */
@Injectable()
export class PhoneCryptoService {
  private readonly encKey: Buffer;
  private readonly hmacKey: string;

  constructor(config: ConfigService) {
    this.encKey = Buffer.from(config.getOrThrow<string>('PHONE_ENC_KEY'), 'hex');
    this.hmacKey = config.getOrThrow<string>('PHONE_HMAC_KEY');
  }

  /** 输出格式：v1.<iv>.<tag>.<ciphertext>（均为 base64url） */
  encrypt(phone: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALGORITHM, this.encKey, iv);
    const encrypted = Buffer.concat([cipher.update(phone, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [VERSION, iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join(
      '.',
    );
  }

  decrypt(payload: string): string {
    const [version, ivPart, tagPart, dataPart] = payload.split('.');
    if (version !== VERSION || !ivPart || !tagPart || !dataPart) {
      throw new Error('手机号密文格式不正确');
    }
    const decipher = createDecipheriv(ALGORITHM, this.encKey, Buffer.from(ivPart, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(dataPart, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  /** HMAC-SHA256，十六进制 64 字符，落 char(64) 列 */
  hash(phone: string): string {
    return createHmac('sha256', this.hmacKey).update(phone, 'utf8').digest('hex');
  }

  /** 展示用脱敏：138****6621 */
  mask(phone: string): string {
    if (phone.length !== 11) return '***';
    return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
  }
}

@Global()
@Module({
  providers: [PhoneCryptoService],
  exports: [PhoneCryptoService],
})
export class CryptoModule {}
