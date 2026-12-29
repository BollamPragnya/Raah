// The only file other modules may import from catalogue.
export { CatalogueModule } from './catalogue.module';
export {
  CatalogueFacade,
  type BatchInfo,
  type CatalogueProductType,
  type CustomisablePackage,
  type HomeCatalogue,
  type HomePlace,
  type SearchSource,
  type ProductInfo,
} from './application/catalogue-facade.service';
export { MediaService, type MediaView } from './application/media.service';
export { CatalogueAdminService } from './application/catalogue-admin.service';
