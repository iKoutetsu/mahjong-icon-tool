import type { Metadata } from "next";
import { Baloo_2, Nunito } from "next/font/google";
import "./globals.css";

const display = Baloo_2({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const body = Nunito({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "节日麻将图标生成器",
  description: "输入节日或主题名称，自动生成卡通游戏图标，排列在麻将牌组上，支持预览、调整和导出。",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN" className={`${display.variable} ${body.variable}`} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var d=localStorage.getItem("dark-mode");if(d!=="false")document.documentElement.classList.add("dark");var k=localStorage.getItem("design-ref-studio-davinci-apikey");var kd=localStorage.getItem("design-ref-studio-davinci-apikey-date");var t=new Date();var today=t.getFullYear()+"-"+String(t.getMonth()+1).padStart(2,"0")+"-"+String(t.getDate()).padStart(2,"0");var needLogin=!k||!k.trim()||(kd!==today);if(needLogin){document.documentElement.dataset.needLogin="1"}}catch(e){}})()`,
          }}
        />
        <style
          dangerouslySetInnerHTML={{
            __html: `html[data-need-login] body::before{content:"";position:fixed;inset:0;z-index:99997;background:rgba(0,0,0,0.6);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);transition:opacity 0.15s}html[data-need-login="done"] body::before{opacity:0;pointer-events:none}`,
          }}
        />
      </head>
      <body className="min-h-screen" suppressHydrationWarning>{children}</body>
    </html>
  );
}
