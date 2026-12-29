import { Module } from '@nestjs/common';
import { CrmReportsService } from './application/crm-reports.service';
import { CustomersService } from './application/customers.service';
import { LeadsService } from './application/leads.service';
import { CrmAdminController, CrmController } from './presentation/crm.controller';

@Module({
  controllers: [CrmController, CrmAdminController],
  providers: [CustomersService, LeadsService, CrmReportsService],
  exports: [CustomersService, LeadsService],
})
export class TenantCrmModule {}
