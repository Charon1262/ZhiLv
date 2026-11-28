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
import { SessionService } from './session.service';
import type { TracedRequest } from '../common/trace.middleware';

export const ALLOW_DEACTIVATED = 'allow-deactivated';
/** 注销冷静期内仍可访问的接口（撤销注销） */
export const AllowDeactivated = () => SetMetadata(ALLOW_DEACTIVATED, true);

/**
 * 会话守卫：Authorization: Bearer <token> -> Redis 会话。
 * 失效、被踢下线、账号停用（会话已删）都会在这里返回 401；
 * 处于注销冷静期的账号只允许访问显式放行的接口。
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly sessions: SessionService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<TracedRequest>();
    const token = extractToken(request.headers.authorization);
    if (!token) {
      throw new UnauthorizedException({
        code: ErrorCode.Unauthorized,
        message: '未登录或登录已失效',
      });
    }

    const session = await this.sessions.get(token);
    if (!session) {
      throw new UnauthorizedException({
        code: ErrorCode.Unauthorized,
        message: '登录已失效，请重新登录',
      });
    }

    if (session.status === 'deactivated') {
      const allowed = this.reflector.getAllAndOverride<boolean>(ALLOW_DEACTIVATED, [
        context.getHandler(),
        context.getClass(),
      ]);
      if (!allowed) {
        throw new ForbiddenException({
          code: ErrorCode.AccountDeactivating,
          message: '账号注销冷静期中，只能撤销注销',
        });
      }
    }

    request.user = { id: session.id, role: session.role };
    return true;
  }
}

export function extractToken(header?: string): string | null {
  if (!header?.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): { id: number; role: 'user' | 'admin' } | undefined => {
    return context.switchToHttp().getRequest<TracedRequest>().user;
  },
);

@Global()
@Module({
  providers: [SessionService, SessionGuard],
  exports: [SessionService, SessionGuard],
})
export class AuthModule {}
