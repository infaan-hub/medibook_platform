/**
 * PM2 cluster config for load-balanced Node deployment.
 *
 * Usage:
 *   npm run build
 *   npx pm2 start ecosystem.config.cjs --env production
 *
 * Notes:
 * - WebSocket/SSE realtime uses in-process state. For multi-instance
 *   deployments use sticky sessions at the load balancer (see nginx.medibook.conf)
 *   or move realtime fan-out to Redis pub/sub.
 * - Set REDIS_URL so cache/rate-limit state is shared across instances.
 */
module.exports = {
  apps: [
    {
      name: "medibook",
      script: "server.js",
      args: "production",
      cwd: __dirname,
      instances: process.env.WEB_CONCURRENCY || "max",
      exec_mode: "cluster",
      watch: false,
      max_memory_restart: "512M",
      env_production: {
        NODE_ENV: "production",
        PORT: process.env.PORT || 3000,
      },
      // Graceful shutdown: server.js handles SIGINT/SIGTERM.
      kill_timeout: 10000,
      listen_timeout: 10000,
    },
  ],
};
