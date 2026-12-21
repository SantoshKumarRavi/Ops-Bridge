/** Use an isolated build directory for test servers when requested. */
const nextConfig = {
  ...(process.env.HOSTED_INTAKE === 'true' ? { output: 'export' } : {}),
  distDir: process.env.NEXT_DIST_DIR || '.next',
};

export default nextConfig;
