# syntax=docker/dockerfile:1
# Multi-stage build for the Munaxa School API. Build context MUST be this repository's
# root. Example: docker build -f apps/api/Dockerfile -t munaxa-school-api .
#
# The shared design system is a registry dependency (@munaxa/*), not a workspace member,
# so the build needs a token with `read:packages`:
#   docker build --secret id=github_token,env=GITHUB_TOKEN -f apps/api/Dockerfile .

# One operating system for every stage, pinned by digest so a rebuild of the same commit starts from
# the same bytes: the base Munaxa Identity ships (identity apps/api/Dockerfile, identity#20),
# node:22-alpine (Node 22.23.5, Alpine 3.24.4) as published on 11 Nov 2026, with zlib raised to
# 1.4-r0. The floating `node:22-alpine` tag this file used before resolved to zlib 1.3.2-r1, which
# ECR rates CVE-2026-4738 CRITICAL (it is the finding in munaxa-work/api:b490b25, built the same
# way). Alpine's aports secfixes list the fix in zlib 1.4-r0 (main/zlib/APKBUILD, 3.24-stable).
# When an official node:22-alpine digest ships zlib 1.4 or later, move the pin and drop the upgrade.
# The version is exact, so if Alpine replaces 1.4-r0 the build fails here instead of drifting.
# .github/scripts/verify-image.sh checks the result.
# Base moved 17 Dec 2026 to node:22-alpine3.24 (Node 22.24.0, Alpine 3.24.4, published 9 Dec 2026): the CI scan
# (Grype) reports CVE-2026-143941, -143942, -143943 and -143948 (HIGH) in Node 22.23.5, fixed in 22.24.0.
# The alpine3.24 tag keeps the same Alpine release (plain node:22-alpine moved to Alpine 3.25), so the package pins below still apply.
ARG NODE_IMAGE=node:22-alpine3.24@sha256:c61d3350ca158f233d0089b94230c2225bbad04cf25d7c7b9f7dd1a113ff8a75

FROM ${NODE_IMAGE} AS os
# OpenSSL is raised to 3.5.10-r0 (1 Dec 2026, Alpine v3.24/main; fixes CVE-2026-107493, -107494, -121482, -124709 and -84786) on the same terms: the pinned image ships libssl3 and libcrypto3
# 3.5.9-r0, which the CI image scan of 20 Nov 2026 (Grype) reports with 4 HIGH findings
# (CVE-2026-88823, CVE-2026-95691, CVE-2026-95692, CVE-2026-107496), all fixed in Alpine's 3.5.9-r1
# (aports 3.24-stable main/openssl/APKBUILD secfixes). Exact versions; the loop fails the build if
# Alpine replaces any of them.
# The split is the point: `apk list -I <name>` prints `<name>-<version> <arch> ...` and $1 is the first word.
# BusyBox is raised to 1.37.0-r32 on the same terms (2 Dec 2026): the CI scan (Grype) reports CVE-2026-140044 HIGH
# in busybox, busybox-binsh and ssl_client 1.37.0-r31, fixed in 1.37.0-r32.
# Moved to 1.37.0-r34 (17 Dec 2026): Alpine replaced r32 in v3.24/main, so the r32 pin no longer resolves; r34 keeps
# the CVE-2026-140044 fix and adds CVE-2026-38754 (r33) and CVE-2026-38753 (r34) (aports 3.24-stable main/busybox secfixes).
# BusyBox is a MINIMUM since 18 Dec 2026 (was exact): Alpine rebuilt busybox three times in two weeks (r32, r34, r35)
# and drops the old build each time, so an exact pin broke the build twice. `>=1.37.0-r35` still guarantees
# CVE-2026-140044 (r32), -38754 (r33), -38753 (r34), CVE-2025-60876, CVE-2026-124747, -38755 (r35) are fixed
# (aports 3.24-stable main/busybox secfixes), takes later fixes automatically, and the check below still fails the
# build if anything older is installed.
# hadolint ignore=SC2046
RUN apk add --no-cache 'zlib=1.4-r0' 'libssl3=3.5.10-r0' 'libcrypto3=3.5.10-r0' \
      'busybox>=1.37.0-r35' 'busybox-binsh>=1.37.0-r35' 'ssl_client>=1.37.0-r35' && \
    for want in zlib=1.4-r0 libssl3=3.5.10-r0 libcrypto3=3.5.10-r0; do \
      name="${want%%=*}" && set -- $(apk list -I "$name" 2>/dev/null) && installed="${1#"$name"-}" && \
      if [ "$installed" != "${want#*=}" ]; then \
        echo "$name is '$installed', expected ${want#*=}" >&2; exit 1; \
      fi; \
    done && \
    for want in busybox=1.37.0-r35 busybox-binsh=1.37.0-r35 ssl_client=1.37.0-r35; do \
      name="${want%%=*}" && set -- $(apk list -I "$name" 2>/dev/null) && installed="${1#"$name"-}" && \
      case "$(apk version -t "$installed" "${want#*=}")" in '='|'>') ;; \
        *) echo "$name is '$installed', expected ${want#*=} or later" >&2; exit 1 ;; esac; \
    done

# ---------- Base ----------
FROM os AS base
RUN corepack enable
WORKDIR /repo

# ---------- Dependencies ----------
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc turbo.json ./
COPY apps/api/package.json apps/api/
COPY packages/ packages/
COPY prisma/ prisma/
# The committed .npmrc holds only the scope mapping — pnpm refuses env-var auth from a
# project .npmrc. Write the credential to the user-level file from the secret, and remove
# it in the same RUN so the token never lands in a committed layer.
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    --mount=type=secret,id=github_token,env=GITHUB_TOKEN,required=false \
    set -eu; \
    if [ -n "${GITHUB_TOKEN:-}" ]; then \
      printf '//npm.pkg.github.com/:_authToken=%s\n' "$GITHUB_TOKEN" > /root/.npmrc; \
    fi; \
    pnpm install --frozen-lockfile; \
    rm -f /root/.npmrc

# ---------- Build ----------
FROM deps AS build
COPY . .
RUN pnpm --filter @school/api prisma:generate \
    && pnpm --filter @school/api... build
# Assemble a self-contained production bundle. In a pnpm workspace each package's
# dependencies live under apps/api/node_modules (symlinked into node_modules/.pnpm),
# NOT in the root node_modules — so copying /repo/node_modules alone leaves the API's
# own deps (@nestjs/*, @sentry/nestjs, the @school/* workspace packages) missing at
# runtime. `pnpm deploy` collects exactly the production dependency closure (workspace
# packages injected as real files) into one node_modules. `--legacy` is required since
# pnpm 10 for workspaces that don't set inject-workspace-packages=true.
#
# `pnpm deploy` does NOT carry over the `prisma generate` output (the generated client
# under node_modules/.prisma), so regenerate it INTO the bundle afterwards.
# `pnpm deploy` re-resolves the production closure, so it needs registry credentials
# just as much as the install above. It resolves from the destination (/prod/api), where
# the repo's own .npmrc does not apply — hence the user-level file written here, which is
# honoured regardless of working directory. Written and removed inside a single RUN so the
# token never reaches a committed layer.
RUN --mount=type=secret,id=github_token,env=GITHUB_TOKEN,required=false \
    set -eu; \
    if [ -n "${GITHUB_TOKEN:-}" ]; then \
      printf '@munaxa:registry=https://npm.pkg.github.com\n//npm.pkg.github.com/:_authToken=%s\n' "$GITHUB_TOKEN" > /root/.npmrc; \
    fi; \
    pnpm --filter @school/api --prod --legacy deploy /prod/api; \
    cp -r prisma /prod/api/prisma; \
    (cd /prod/api && /repo/node_modules/.bin/prisma generate --schema=/prod/api/prisma/schema.prisma); \
    rm -f /root/.npmrc

# --- migrate -----------------------------------------------------------------------------------
# The release job for the shared AWS stack (munaxa-platform infra/aws): `prisma migrate deploy` as
# the schema owner, then the runtime role's grants (infra/postgres/runtime-grants.sql), once per
# release before the new API starts. Built from the build stage, which still holds the Prisma CLI;
# the runtime image below does not. The task receives DATABASE_MIGRATION_URL (the owner role) only.
FROM build AS migrate
ENV NODE_ENV=production
RUN addgroup -S nodejs && adduser -S migrate -G nodejs
WORKDIR /repo/apps/api
# No package manager or Node tooling at run time. The service never runs npm, npx, corepack, yarn
# or pnpm, and the CI image scan of 20 Nov 2026 found HIGH advisories in exactly those: npm's
# bundled brace-expansion 2.0.2, ip-address 10.1.0, pacote and picomatch 4.0.3, and pnpm 10.33.0.
# Removed, not upgraded: what is not there cannot be exploited or flagged.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/bin/pnpm /usr/local/bin/pnpx \
      /opt/yarn-v* /root/.cache/node /root/.npm
USER migrate
CMD ["sh", "-c", "export DATABASE_URL=\"$DATABASE_MIGRATION_URL\" DIRECT_DATABASE_URL=\"$DATABASE_MIGRATION_URL\" && /repo/node_modules/.bin/prisma migrate deploy --schema=../../prisma/schema.prisma && exec /repo/node_modules/.bin/prisma db execute --schema=../../prisma/schema.prisma --file=../../infra/postgres/runtime-grants.sql"]

# ---------- Runtime ----------
FROM os AS runtime
ENV NODE_ENV=production
WORKDIR /app
# Non-root user (security hardening)
RUN addgroup -S nodejs && adduser -S nestjs -G nodejs

# Complete prod node_modules from the deploy bundle; dist from the build output.
COPY --from=build /prod/api/node_modules ./node_modules
COPY --from=build /repo/apps/api/dist ./dist
COPY --from=build /repo/apps/api/package.json ./package.json
COPY --from=build /repo/prisma ./prisma

# No package manager or Node tooling at run time. The service never runs npm, npx, corepack, yarn
# or pnpm, and the CI image scan of 20 Nov 2026 found HIGH advisories in exactly those: npm's
# bundled brace-expansion 2.0.2, ip-address 10.1.0, pacote and picomatch 4.0.3, and pnpm 10.33.0.
# Removed, not upgraded: what is not there cannot be exploited or flagged.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/bin/pnpm /usr/local/bin/pnpx \
      /opt/yarn-v* /root/.cache/node /root/.npm
USER nestjs
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||4000)+'/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/main.js"]
