/** Use an isolated build directory for test servers when requested. */
const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
};

export default nextConfig;
