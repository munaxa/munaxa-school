# syntax=docker/dockerfile:1
# Multi-stage build for the Munaxa Admin Portal (Next.js standalone).
# Build context MUST be this repository's root:
#   docker build -f apps/admin/Dockerfile -t munaxa-school-admin .
#
# The shared design system is a registry dependency (@munaxa/*), not a workspace member,
# so the build needs a token with `read:packages`:
#   docker build --secret id=github_token,env=GITHUB_TOKEN -f apps/admin/Dockerfile .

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

FROM os AS base
RUN corepack enable
WORKDIR /repo

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc turbo.json ./
COPY apps/admin/package.json apps/admin/
COPY packages/ packages/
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

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# NEXT_PUBLIC_* values are inlined into the client bundle at BUILD time. Declare them as
# build args (Render passes matching service env vars into the Docker build only when an
# ARG of the same name exists) and promote to ENV so `next build` picks them up. Without
# this the admin falls back to http://localhost:4000/api/v1 and the browser can't reach
# the API.
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_ENV
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_ENV=$NEXT_PUBLIC_ENV
RUN pnpm --filter @school/admin... build

FROM os AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
RUN addgroup -S nodejs && adduser -S nextjs -G nodejs

# Next.js standalone output (output: 'standalone'): a self-contained server with only the
# runtime node_modules it needs — no full workspace node_modules in the image. In a pnpm
# workspace the server lands at <standalone>/apps/admin/server.js.
COPY --from=build --chown=nextjs:nodejs /repo/apps/admin/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /repo/apps/admin/.next/static ./apps/admin/.next/static
COPY --from=build --chown=nextjs:nodejs /repo/apps/admin/public ./apps/admin/public

# No package manager or Node tooling at run time. The service never runs npm, npx, corepack, yarn
# or pnpm, and the CI image scan of 20 Nov 2026 found HIGH advisories in exactly those: npm's
# bundled brace-expansion 2.0.2, ip-address 10.1.0, pacote and picomatch 4.0.3, and pnpm 10.33.0.
# Removed, not upgraded: what is not there cannot be exploited or flagged.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/bin/pnpm /usr/local/bin/pnpx \
      /opt/yarn-v* /root/.cache/node /root/.npm
USER nextjs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/admin/server.js"]
