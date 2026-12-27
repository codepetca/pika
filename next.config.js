const { execSync } = require('child_process')
const fs = require('node:fs')
const path = require('node:path')

// pnpm installs Next's optional image processor under its virtual store. Native
// modules run outside webpack, so include the installed platform's binaries and
// their runtime dependencies in the scan handlers' production traces.
const scanTrace = {}
let scanImageEntry = ''
try {
  const entry = require.resolve('sharp', { paths: [require.resolve('next/package.json')] })
  const modules = fs.realpathSync(path.join(__dirname, 'node_modules'))
  scanImageEntry = path.posix.join('node_modules', path.relative(modules, entry).split(path.sep).join('/'))
  const siblings = scanImageEntry.slice(0, scanImageEntry.lastIndexOf('/sharp/'))
  const files = [siblings + '/{sharp,semver,detect-libc,@img/*}/**/*']
  scanTrace['/api/student/tests/**/paper'] = files
  scanTrace['/api/teacher/tests/**/paper/scans/**/file'] = files
  scanTrace['/api/teacher/tests/**/students/**/paper'] = files
  scanTrace['/api/teacher/tests/**/paper/scans/**/booklets/**/import'] = files
  scanTrace['/api/teacher/tests/**/paper/scans/**/booklets/**/writing'] = files
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Release Webpack memory before type checking and page generation.
  experimental: { webpackBuildWorker: true },
  poweredByHeader: false,
  outputFileTracingIncludes: scanTrace,
  devIndicators: process.env.PIKA_E2E_FIXTURES === 'true' ? false : undefined,
  webpack(config, { isServer }) {
    // pdfnative also exports a Node-only stream-to-file helper. The browser
    // report generator never calls it, but webpack still resolves its import.
    if (!isServer) config.resolve.fallback = { ...config.resolve.fallback, fs: false }
    return config
  },
  env: {
    PIKA_PAPER_IMAGE_ENTRY: scanImageEntry,
    NEXT_PUBLIC_APP_VERSION: require('./package.json').version,
    NEXT_PUBLIC_GIT_COMMIT: process.env.VERCEL_GIT_COMMIT_SHA
      || (() => { try { return execSync('git rev-parse HEAD').toString().trim() } catch { return 'unknown' } })(),
    NEXT_PUBLIC_VERCEL_ENV: process.env.VERCEL_ENV || 'development',
  },
  transpilePackages: [
    '@tiptap/core',
    '@tiptap/react',
    '@tiptap/starter-kit',
    '@tiptap/extension-link',
    '@tiptap/extension-placeholder',
  ],
  async headers() {
    const permissionsPolicy = (camera) => ({
      key: 'Permissions-Policy',
      value: [
        'accelerometer=()',
        'browsing-topics=()',
        `camera=${camera}`,
        'display-capture=()',
        'encrypted-media=()',
        'fullscreen=(self)',
        'geolocation=()',
        'gyroscope=()',
        'magnetometer=()',
        'microphone=()',
        'payment=()',
        'usb=()',
      ].join(', '),
    })
    const headers = [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          permissionsPolicy('()'),
        ],
      },
    ]
    if (process.env.PIKA_MOBILE_ATTENDANCE_SCANNER_STUDENT_IDS?.trim()) {
      headers.push(
        { source: '/classrooms', headers: [permissionsPolicy('(self)')] },
        { source: '/classrooms/:classroomId([0-9a-fA-F-]{36})', headers: [permissionsPolicy('(self)')] },
        // Return links retain the result document and its in-memory confirmation.
        { source: '/attendance/check-in/:token([A-Za-z0-9_-]{80,768})', headers: [permissionsPolicy('(self)')] },
        { source: '/attendance/classroom/:token([A-Za-z0-9_-]{43})', headers: [permissionsPolicy('(self)')] },
        { source: '/attendance/room/:roomId([A-Za-z0-9]{16,64})', headers: [permissionsPolicy('(self)')] },
      )
    }
    if (process.env.PIKA_E2E_FIXTURES === 'true') {
      headers.push(
        { source: '/e2e-fixtures/mobile-attendance-scanner', headers: [permissionsPolicy('(self)')] },
        { source: '/e2e-fixtures/teacher-student-tables', headers: [permissionsPolicy('(self)')] },
      )
    }
    return headers
  },
}

module.exports = nextConfig
