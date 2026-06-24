/** @type {import('next').NextConfig} */
const nextConfig = {
  // ⚠ 不要开 output: "standalone".
  // 当 standalone 开启时, Next 14.2 会拒绝 `next start`:
  //   "next start" does not work with "output: standalone" configuration
  // 而 ecosystem.config.cjs 又用的是 `next start` → 启动一定失败 → pm2 自动重启 →
  // EADDRINUSE 雪崩. 这个配置害我们崩了好几次, 留个警告防止哪天又被打开.
  poweredByHeader: false,
  reactStrictMode: true,
  compress: true,

  onDemandEntries: {
    maxInactiveAge: 60 * 1000,
    pagesBufferLength: 5,
  },

  experimental: {
    serverActions: {
      bodySizeLimit: "100mb",
    },
  },
};

export default nextConfig;
