# 日拱一卒 · 生产镜像（零依赖单进程服务）
# 构建目录 = 仓库根目录；数据落在卷 /data（默认 DATA_PATH=/data/data.json）。
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_PATH=/data/data.json

WORKDIR /app

# 应用本体：零第三方运行时依赖，不需要 npm install
COPY package.json server.js index.html sw.js manifest.webmanifest ./
COPY assets ./assets
COPY src ./src
COPY vendor ./vendor

# 数据目录归属运行用户；应用以非 root 运行
RUN mkdir -p /data && chown -R node:node /data /app
USER node

EXPOSE 3000

# 健康检查直接打应用自带的 /api/health
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>{if(!r.ok)throw new Error('unhealthy')}).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
