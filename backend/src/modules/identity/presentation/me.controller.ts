import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/auth/auth.decorators';
import { AuthUser } from '../../../common/auth/auth.types';
import { ProfileService } from '../application/profile.service';
import { TravellerDto, UpdateMeDto, UpdateTravellerDto } from './dto/auth.dto';

@ApiTags('identity')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(private readonly profile: ProfileService) {}

  @Get()
  me(@CurrentUser() user: AuthUser) {
    return this.profile.getMe(user.sub);
  }

  @Put()
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateMeDto) {
    return this.profile.updateMe(user.sub, dto);
  }

  @Delete()
  @HttpCode(204)
  async deleteAccount(@CurrentUser() user: AuthUser): Promise<void> {
    await this.profile.deleteAccount(user.sub);
  }

  @Get('travellers')
  travellers(@CurrentUser() user: AuthUser) {
    return this.profile.listTravellers(user.sub);
  }

  @Post('travellers')
  addTraveller(@CurrentUser() user: AuthUser, @Body() dto: TravellerDto) {
    return this.profile.addTraveller(user.sub, dto);
  }

  @Put('travellers/:id')
  updateTraveller(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTravellerDto,
  ) {
    return this.profile.updateTraveller(user.sub, id, dto);
  }

  @Delete('travellers/:id')
  @HttpCode(204)
  async removeTraveller(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.profile.removeTraveller(user.sub, id);
  }
}
