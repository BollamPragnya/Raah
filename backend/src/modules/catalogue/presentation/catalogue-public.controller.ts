import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../../common/auth/auth.decorators';
import { CatalogueReadService } from '../application/catalogue-read.service';
import { RedirectQueryDto } from './dto/catalogue.dto';

// Short browser TTL, longer shared (CDN) TTL, and serve stale while revalidating.
const CDN = 'public, max-age=30, s-maxage=300, stale-while-revalidate=600';

@ApiTags('catalogue')
@Public()
@Controller()
export class CataloguePublicController {
  constructor(private readonly read: CatalogueReadService) {}

  @Get('destinations')
  @Header('Cache-Control', CDN)
  destinations() {
    return this.read.listDestinations();
  }

  @Get('destinations/:slug')
  @Header('Cache-Control', CDN)
  destination(@Param('slug') slug: string) {
    return this.read.getDestination(slug);
  }

  @Get('packages/:slug')
  @Header('Cache-Control', CDN)
  pkg(@Param('slug') slug: string) {
    return this.read.getPackage(slug);
  }

  @Get('experiences/:slug')
  @Header('Cache-Control', CDN)
  experience(@Param('slug') slug: string) {
    return this.read.getExperience(slug);
  }

  /** Events still to come. ?featured=1 returns only the ones chosen for the home page. */
  @Get('events')
  @Header('Cache-Control', CDN)
  events(@Query('featured') featured?: string, @Query('limit') limit?: string) {
    return this.read.listEvents({ featured: featured === '1' || featured === 'true', limit: Number(limit) || undefined });
  }

  @Get('events/:slug')
  @Header('Cache-Control', CDN)
  event(@Param('slug') slug: string) {
    return this.read.getEvent(slug);
  }

  @Get('pages/:slug')
  @Header('Cache-Control', CDN)
  page(@Param('slug') slug: string) {
    return this.read.getPage(slug);
  }

  /** Same page, under the CMS contract path (K16): blocks plus the media and collection cards they use. */
  @Get('cms/pages/:slug')
  @Header('Cache-Control', CDN)
  cmsPage(@Param('slug') slug: string) {
    return this.read.getPage(slug);
  }

  @Get('collections/:slug')
  @Header('Cache-Control', CDN)
  collection(@Param('slug') slug: string) {
    return this.read.getCollection(slug);
  }

  /** The web app asks this before rendering a 404. */
  @Get('redirects/resolve')
  @Header('Cache-Control', 'public, max-age=60')
  async resolve(@Query() q: RedirectQueryDto) {
    return (await this.read.resolveRedirect(q.path)) ?? { toPath: null, status: 404 };
  }

  @Get('seo/sitemap')
  @Header('Cache-Control', CDN)
  sitemap() {
    return this.read.sitemap();
  }
}
