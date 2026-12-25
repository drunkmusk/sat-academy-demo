import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./theme.css";
import SegmentSlide from "./shared/SegmentSlide";

// iPad Pro launch screens (CSS pixels at 2x). The installed app shows these while it opens.
const splash = (name: string, w: number, h: number) => [
  {
    url: `/splash/${name}-portrait.png`,
    media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: 2) and (orientation: portrait)`,
  },
  {
    url: `/splash/${name}-landscape.png`,
    media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: 2) and (orientation: landscape)`,
  },
];

export const metadata: Metadata = {
  title: "Sample Prep Demo",
  applicationName: "Sample Prep Demo",
  description: "SAT Math practice platform demo: original sample questions, a Desmos calculator and progress tracking.",
  manifest: "/manifest.webmanifest",
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-32.png", type: "image/png", sizes: "32x32" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
    ],
    shortcut: "/favicon.ico",
    apple: [
      { url: "/apple-touch-icon-167.png", sizes: "167x167" },
      { url: "/apple-touch-icon-152.png", sizes: "152x152" },
      { url: "/apple-touch-icon.png", sizes: "180x180" },
    ],
  },
  // "Add to Home Screen" on iPad: opens full screen without the browser bars, named "Sample Prep"
  appleWebApp: {
    capable: true,
    title: "Sample Prep",
    statusBarStyle: "default",
    startupImage: [
      ...splash("ipad-pro-13-m4", 1032, 1376),
      ...splash("ipad-pro-11-m4", 834, 1210),
      ...splash("ipad-pro-12-9", 1024, 1366),
      ...splash("ipad-pro-11", 834, 1194),
    ],
  },
};

export const viewport: Viewport = {
  // This framework has no viewportFit option and joins the values as text, so viewport-fit=cover rides along with the width.
  // It lets the page use the whole screen; safe-area padding in theme.css keeps controls clear of the home indicator.
  width: "device-width, viewport-fit=cover",
  initialScale: 1,
  themeColor: "#f6f3ea",
};

// Marks the page when it runs as an installed app or on an iPad, so styles and screens can adapt before first paint
const detect = `(function(){try{var d=document.documentElement,ua=navigator.userAgent,ios=/iPad|iPhone|iPod/.test(ua)||(ua.indexOf("Macintosh")>-1&&navigator.maxTouchPoints>1);if(navigator.standalone||window.matchMedia("(display-mode: standalone)").matches)d.dataset.standalone="1";if(ios)d.dataset.ios="1";if(/iPad/.test(ua)||(ua.indexOf("Macintosh")>-1&&navigator.maxTouchPoints>1))d.dataset.ipad="1";}catch(e){}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="chalk" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: detect }} />
      </head>
      <body>
        {children}
        <SegmentSlide />
      </body>
    </html>
  );
}
