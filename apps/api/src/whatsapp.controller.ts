import { BadRequestException, Body, Controller, Delete, Get, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AccessGuard, CurrentUser, OwnerGuard } from './guards';
import type { Principal } from './guards';
import { WhatsAppService } from './whatsapp.service';

@Controller('organization/whatsapp')
@UseGuards(AccessGuard, OwnerGuard)
export class WhatsAppController {
  constructor(private readonly whatsapp: WhatsAppService) {}
  @Get()
  status(@CurrentUser() user: Principal) { return this.whatsapp.connectionStatus(user.orgId); }
  @Post('connect')
  connect(@CurrentUser() user: Principal, @Body() input: unknown) {
    const parsed = z.object({ code: z.string().min(1).max(2048), businessAccountId: z.string(), phoneNumberId: z.string() }).strict().safeParse(input);
    if (!parsed.success) throw new BadRequestException('Invalid Meta connection details');
    return this.whatsapp.connect(user.orgId, parsed.data.code, parsed.data.businessAccountId, parsed.data.phoneNumberId);
  }
  @Post('test')
  test(@CurrentUser() user: Principal, @Body() input: unknown) {
    const parsed = z.object({ phone: z.string() }).strict().safeParse(input);
    if (!parsed.success) throw new BadRequestException('Enter a test phone number');
    return this.whatsapp.sendTest(user.orgId, parsed.data.phone);
  }
  @Delete()
  disconnect(@CurrentUser() user: Principal) { return this.whatsapp.disconnect(user.orgId); }
}
