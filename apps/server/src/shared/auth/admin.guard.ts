import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Global,
  Injectable,
  Module,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode } from '@zhilv/contracts';
import type { AdminIdentity } from '@zhilv/contracts';
import { AdminSessionService } from './admin-session.service';
import { extractToken } from './auth.module';
import type { TracedRequest } from '../common/trace.middleware';

export const ADMIN_PERMISSIONS = 'admin-permissions';

/** 声明接口所需权限点，多个权限为「且」关系 */
export const RequirePermission = (...permissions: string[]) =>
  SetMetadata(ADMIN_PERMISSIONS, permissions);

export interface AdminRequest extends TracedRequest {
  admin?: AdminIdentity;
}

/**
 * 后台守卫：校验后台会话 + 权限点。
 * 权限在登录时算好放进会话，请求时只比对，不再查库。
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(
    private readonly sessions: AdminSessionService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AdminRequest>();
    const token = extractToken(request.headers.authorization);
    if (!token) {
      throw new UnauthorizedException({ code: ErrorCode.Unauthorized, message: '请先登录后台' });
    }

    const admin = await this.sessions.get(token);
    if (!admin) {
      throw new UnauthorizedException({ code: ErrorCode.Unauthorized, message: '后台登录已失效' });
    }

    const required = this.reflector.getAllAndOverride<string[]>(ADMIN_PERMISSIONS, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (required && required.length > 0) {
      const missing = required.filter((code) => !admin.permissions.includes(code));
      if (missing.length > 0) {
        throw new ForbiddenException({
          code: ErrorCode.AdminForbidden,
          message: `缺少权限：${missing.join('、')}`,
        });
      }
    }

    request.admin = admin;
    return true;
  }
}

export const CurrentAdmin = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AdminIdentity | undefined =>
    context.switchToHttp().getRequest<AdminRequest>().admin,
);

@Global()
@Module({
  providers: [AdminSessionService, AdminGuard],
  exports: [AdminSessionService, AdminGuard],
})
export class AdminAuthSharedModule {}
