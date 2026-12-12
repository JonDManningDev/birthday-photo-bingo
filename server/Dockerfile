FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498 AS build
WORKDIR /app
RUN apk add --no-cache vips-dev build-base python3 pkgconf vips-heif libheif-libde265
COPY package*.json tsconfig.base.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci --workspace server --include-workspace-root && pkg-config --atleast-version=8.18.8 vips-cpp \
 && SHARP_FORCE_GLOBAL_LIBVIPS=1 npm_config_nodedir=/usr/local npm explore sharp -- npm run build
COPY board-lines.json ./
COPY server/ server/
RUN npm run build --workspace server

FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498
WORKDIR /app
RUN apk add --no-cache vips vips-cpp vips-heif libheif-libde265 ffmpeg
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server/package.json /app/server/package.json
COPY --from=build /app/server/dist /app/server/dist
COPY board-lines.json ./
COPY server/test/fixtures/portrait-rotation.heic /tmp/codec-check.heic
RUN node --input-type=module -e "import sharp from 'sharp'; const {info} = await sharp('/tmp/codec-check.heic').autoOrient().raw().toBuffer({resolveWithObject:true}); if(info.width !== 64 || info.height !== 96) throw Error('HEIC orientation check failed')"
USER node
CMD ["node", "server/dist/index.js"]
