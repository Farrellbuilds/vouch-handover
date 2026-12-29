/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Ensure the sample data files are bundled into the serverless function,
  // since page.tsx reads night-logs.md from disk at request time.
  outputFileTracingIncludes: {
    "/": ["./data/**"],
  },
};

export default nextConfig;
