import type { Metadata, Viewport } from "next";
import { Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { DialogHost } from "@/components/ui/confirm";
import { ToastHost } from "@/components/ui/toast";
import { QueryProvider } from "@/lib/query-provider";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Raah Ops", template: "%s | Raah Ops" },
  description: "Admin and operations console",
  robots: { index: false, follow: false },
  icons: { icon: "/raah-icon.svg" },
};

// The console is light only: tell the browser so form controls and scrollbars never go dark.
export const viewport: Viewport = { colorScheme: "light", themeColor: "#176b5b" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${jakarta.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <QueryProvider>{children}</QueryProvider>
        <DialogHost />
        <ToastHost />
      </body>
    </html>
  );
}
