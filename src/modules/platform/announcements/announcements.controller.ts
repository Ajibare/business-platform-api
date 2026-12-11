import {
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentActor } from '../../../common/decorators/current-actor.decorator';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import type { RequestActor } from '../branches/branch-access.service';
import { AnnouncementsService } from './announcements.service';

@Controller('announcements')
@UseGuards(JwtAuthGuard)
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Get()
  list(
    @CurrentActor() actor: RequestActor,
    @Query('limit') limit?: string,
  ) {
    return this.announcements.list(actor.organizationId, actor.userId, {
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('unread-count')
  unreadCount(@CurrentActor() actor: RequestActor) {
    return this.announcements.unreadCount(actor.organizationId, actor.userId);
  }

  @Post(':id/read')
  markRead(
    @CurrentActor() actor: RequestActor,
    @Param('id') id: string,
  ) {
    return this.announcements.markRead(
      actor.organizationId,
      actor.userId,
      id,
    );
  }
}
