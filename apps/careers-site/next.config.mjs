const basePath = process.env.PAGES_BASE_PATH;
export default basePath ? { output: 'export', basePath, trailingSlash: true } : {};
