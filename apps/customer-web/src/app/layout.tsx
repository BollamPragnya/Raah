import type { Metadata, Viewport } from "next";
import { Archivo, Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { ConsentBanner, PageViews } from "@/components/common/analytics";
import { ChatWidget } from "@/components/common/chat-widget";
import { DialogHost } from "@/components/ui/confirm";
import { PageMain } from "@/components/common/page-main";
import { Footer } from "@/components/footer/footer";
import { Navbar } from "@/components/navbar/navbar";
import { BrandProvider } from "@/lib/brand-context";
import { themeCss } from "@/lib/brand";
import { publicGet } from "@/lib/public-api";
import { QueryProvider } from "@/lib/query-provider";
import { getServices } from "@/lib/services-server";
import { narrowServices } from "@/lib/service-routes";
import { getTenantSite, requestHost, tenantMode } from "@/lib/tenant-site";
import type { HomeMenu } from "@/types/home";
import "./globals.css";
import "./journal.css";

const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// Sturdy display face for the home page's headings: poster and signage feel, upright, no italics.
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], weight: ["600", "800", "900"], display: "swap" });

const MAIN: Metadata = {
  title: { default: "Raah - holidays, experiences and hotels", template: "%s | Raah" },
  description: "Book holiday packages, experiences and hotels with transparent all-in pricing and a consultant on call.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  // Declared here and not as app/favicon.ico: those file icons are added to every page, so a partner's favicon would
  // sit beside Raah's and the browser could pick the wrong one.
  icons: { icon: "/raah-icon.svg" },
};

/** Raah's own metadata, or the white-label business's when this deployment serves tenant sites. */
export async function generateMetadata(): Promise<Metadata> {
  const brand = await getTenantSite();
  if (!brand) {
    // On the tenant deployment an unknown host must not advertise Raah either.
    return tenantMode() ? { title: "Site not found", robots: { index: false } } : MAIN;
  }
  const host = (await requestHost()) ?? brand.host;
  return {
    title: { default: brand.title, template: `%s | ${brand.name}` },
    description: brand.description ?? undefined,
    metadataBase: new URL(`https://${host}`),
    // The business's favicon; its logo if it has not uploaded one. Never Raah's own icon on a partner's site.
    icons: brand.faviconUrl ?? brand.logoUrl ? { icon: (brand.faviconUrl ?? brand.logoUrl)!, shortcut: (brand.faviconUrl ?? brand.logoUrl)! } : undefined,
    openGraph: { siteName: brand.name, title: brand.title, description: brand.description ?? undefined, images: brand.logoUrl ? [brand.logoUrl] : undefined },
  };
}

// The storefront is light only: tell the browser so form controls and scrollbars never go dark.
export async function generateViewport(): Promise<Viewport> {
  const brand = await getTenantSite();
  return { colorScheme: "light", themeColor: brand?.primaryColor ?? "#176b5b" };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The footer's page links come from the database (cached for two minutes).
  const menuData = await publicGet<HomeMenu>("home/menu", 120);
  const menu = menuData ?? undefined;
  const brand = await getTenantSite();
  const services = narrowServices(await getServices(), brand?.services);
  // The tenant deployment shows a plain notice for a host that is not an active white-label site.
  if (tenantMode() && !brand) {
    return (
      <html lang="en" className="h-full antialiased">
        <body className="grid min-h-full place-items-center p-8 text-center">
          <p className="text-lg font-semibold">This website is not available.</p>
        </body>
      </html>
    );
  }
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${jakarta.variable} ${geistMono.variable} ${archivo.variable} h-full antialiased`}>
      <body data-storefront={brand ? "tenant" : "main"} className="flex min-h-full flex-col">
        {brand && <style dangerouslySetInnerHTML={{ __html: themeCss(brand) }} />}
        <BrandProvider brand={brand}>
        <QueryProvider>
          <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:shadow-lift">
            Skip to content
          </a>
          <Navbar services={services} />
          <PageMain services={services}>{children}</PageMain>
          <Footer menu={menu} services={services} brand={brand} />
          <PageViews />
          {!brand && <ChatWidget />}
          <ConsentBanner />
          <DialogHost />
        </QueryProvider>
        </BrandProvider>
      </body>
    </html>
  );
}
