import { Injectable, Module, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { SessionService } from './session.service';
import { extractToken } from './auth.module';
import type { TracedRequest } from '../common/trace.middleware';

/**
 * 可选登录守卫：有 token 且有效就注入用户，没有也放行。
 * 用于首页这类「未登录可浏览、登录后个性化」的接口（FR-HOME-02）。
 */
@Injectable()
export class OptionalSessionGuard implements CanActivate {
  constructor(private readonly sessions: SessionService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<TracedRequest>();
    const token = extractToken(request.headers.authorization);
    if (!token) return true;

    const session = await this.sessions.get(token);
    if (session) {
      request.user = { id: session.id, role: session.role };
    }
    return true;
  }
}

@Module({
  providers: [OptionalSessionGuard],
  exports: [OptionalSessionGuard],
})
export class OptionalAuthModule {}
