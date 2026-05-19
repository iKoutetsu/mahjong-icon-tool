import type { Metadata } from "next";
import { Baloo_2, Nunito } from "next/font/google";
import "./globals.css";
import "./skin.css";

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
        {/* 显式声明 light-only, 避免 Chrome Auto Dark Mode / 国产浏览器夜间模式
            对未声明 color-scheme 的页面自动反色 (现象: 同事电脑上整页偏棕). */}
        <meta name="color-scheme" content="light only" />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=new Date();var today=t.getFullYear()+"-"+String(t.getMonth()+1).padStart(2,"0")+"-"+String(t.getDate()).padStart(2,"0");var dk=localStorage.getItem("design-ref-studio-davinci-apikey");var dkd=localStorage.getItem("design-ref-studio-davinci-apikey-date");var ok=localStorage.getItem("design-ref-studio-apikey");var oke=localStorage.getItem("design-ref-studio-apikey-expiry");var davinciOk=dk&&dk.trim()&&dkd===today;var openaiOk=ok&&ok.trim()&&oke&&today<=oke;var needLogin=!davinciOk||!openaiOk;if(needLogin){document.documentElement.dataset.needLogin="1"}}catch(e){}})()`,
          }}
        />
        <style
          dangerouslySetInnerHTML={{
            __html: `html[data-need-login] body{overflow:hidden!important}html[data-need-login] body::before{content:"";position:fixed;inset:0;z-index:99997;background:rgba(0,0,0,0.85);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);transition:opacity 0.15s}html[data-need-login="done"] body::before{opacity:0;pointer-events:none}`,
          }}
        />
      </head>
      <body className="min-h-screen" suppressHydrationWarning>{children}</body>
    </html>
  );
}
