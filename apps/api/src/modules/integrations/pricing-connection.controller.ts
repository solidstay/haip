import { BadGatewayException, Body, Controller, ForbiddenException, Get, Header, HttpCode, HttpException, NotFoundException, Param, Post, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { isUUID } from 'class-validator';
import { CurrentUser, type AuthUser } from '../auth/current-user.decorator';
import { PermissionsService } from '../auth/permissions.service';
import { Roles } from '../auth/roles.decorator';

const actions = new Set(['connect', 'discover', 'preview', 'enable', 'default-schedule', 'schedule', 'pause', 'resume', 'check', 'cancel-replacement']);

@ApiTags('integrations')
@Roles('admin')
@Controller('admin/pricing-connection')
export class PricingConnectionController {
  constructor(private readonly permissions: PermissionsService) {}

  private async adapter(path: string, actor?: string, body?: unknown) {
    const base = process.env['PRICING_ADMIN_URL'];
    const token = process.env['PRICING_ADMIN_TOKEN'];
    if (!base || !token) throw new NotFoundException('Pricing connection is unavailable.');
    let response: Response;
    try {
      response = await fetch(new URL(path, base), { method: body === undefined ? 'GET' : 'POST',
        redirect: 'error', signal: AbortSignal.timeout(path === '/preview' ? 330000 : 45000),
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...(actor ? { 'x-staff-sub': actor } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    } catch { throw new ServiceUnavailableException('The pricing connection is temporarily unavailable.'); }
    const result: any = await response.json().catch(() => { throw new BadGatewayException('Unexpected pricing connection response.'); });
    if (!response.ok) throw new HttpException(typeof result?.message === 'string' ? result.message : 'Pricing connection request failed.', response.status);
    return result;
  }

  private async scope(user: AuthUser) {
    if (!user?.roles?.includes('admin') || !user.sub) throw new ForbiddenException();
    const scope = await this.adapter('/scope');
    if (!Array.isArray(scope?.propertyIds) || !scope.propertyIds.length || !scope.propertyIds.every((id: unknown) => typeof id === 'string' && isUUID(id))) {
      throw new ServiceUnavailableException('Pricing connection scope is unavailable.');
    }
    const local = await this.permissions.findLocalUser(user.sub, user.email);
    if (!local) throw new ForbiddenException();
    for (const id of scope.propertyIds) {
      const grants = await this.permissions.getEffectivePermissions(local.id, id);
      if (!['settings.manage', 'rateplans.manage'].every(key => grants.includes(key))) throw new ForbiddenException();
    }
    return scope;
  }

  @Get('access') @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Discover the optional portfolio pricing settings' })
  async access(@CurrentUser() user: AuthUser) {
    if (!process.env['PRICING_ADMIN_URL'] || !process.env['PRICING_ADMIN_TOKEN']) return { available: false };
    try { const scope = await this.scope(user); return { available: true, provider: scope.provider }; }
    catch (e) { if (e instanceof ForbiddenException) return { available: false }; throw e; }
  }

  @Get() @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'View account, matched listings and sync status' })
  async status(@CurrentUser() user: AuthUser) {
    await this.scope(user);
    return this.adapter('/status');
  }

  @Get('backup') @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Export the encrypted pricing connection for recovery' })
  async backup(@CurrentUser() user: AuthUser) {
    await this.scope(user);
    return this.adapter('/backup');
  }

  @Post(':action') @HttpCode(200) @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Manage the configured pricing provider for all participating properties' })
  async update(@Param('action') action: string, @Body() body: Record<string, unknown>, @CurrentUser() user: AuthUser) {
    if (!actions.has(action)) throw new NotFoundException();
    await this.scope(user);
    return this.adapter('/' + action, user.sub, body);
  }
}
