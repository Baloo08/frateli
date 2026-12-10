import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  experimental: {
    authInterrupts: true,
  },
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["@node-rs/argon2", "pg", "nodemailer", "bullmq", "ioredis"],
};

export default nextConfig;
