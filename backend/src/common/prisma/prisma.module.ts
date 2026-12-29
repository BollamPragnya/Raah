import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { RlsGuard } from './rls-guard';

@Global()
@Module({ providers: [PrismaService, RlsGuard], exports: [PrismaService] })
export class PrismaModule {}
